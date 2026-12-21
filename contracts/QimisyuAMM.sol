// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title QimisyuAMM
/// @notice QIMISYU's own constant-product AMM for QMS Testnet — one contract,
/// many pools, Uniswap V2 style with a 0.3% swap fee that stays in the pool
/// for liquidity providers. Built because QMS has no official swap in its
/// docs; QIMISYU routes swaps here instead of a third-party DEX router.
///
/// Design notes (testnet, deliberately simple and auditable):
/// - A pool is keyed by the sorted token pair (token0 < token1) and is
///   created automatically by the first addLiquidity call for that pair.
/// - LP positions are internal shares (not ERC-20 tokens):
///   shares[poolId][account], totalled in Pool.totalShares.
/// - The first deposit locks MINIMUM_LIQUIDITY (1000) shares at 0xdead,
///   like Uniswap, so a pool can never be fully drained / share price
///   manipulated from an empty pool.
/// - Native QMS enters/leaves through QimisyuWQMS (constructor argument);
///   the *ETH functions keep Uniswap V2 naming for frontend familiarity.
/// - Reserves are tracked in storage and updated before any outbound
///   transfer (checks-effects-interactions), plus a reentrancy guard on
///   every state-changing entry point.
/// - The owner can pause swaps and liquidity adds in an emergency;
///   removing liquidity is never paused so LPs can always exit.

interface IERC20Minimal {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

interface IWQMS is IERC20Minimal {
    function deposit() external payable;
    function withdraw(uint256 amount) external;
}

contract QimisyuAMM {
    address public owner;
    IWQMS public immutable WQMS;
    bool public paused;

    uint256 public constant MINIMUM_LIQUIDITY = 1000;
    address internal constant DEAD = address(0xdead);

    struct Pool {
        address token0;
        address token1;
        uint256 reserve0;
        uint256 reserve1;
        uint256 totalShares;
        bool exists;
    }

    mapping(bytes32 => Pool) public pools;
    /// @notice LP shares per pool per account.
    mapping(bytes32 => mapping(address => uint256)) public shares;

    uint256 private _lock = 1;

    event PoolCreated(bytes32 indexed poolId, address indexed token0, address indexed token1);
    event LiquidityAdded(
        bytes32 indexed poolId,
        address indexed provider,
        uint256 amount0,
        uint256 amount1,
        uint256 sharesMinted
    );
    event LiquidityRemoved(
        bytes32 indexed poolId,
        address indexed provider,
        uint256 amount0,
        uint256 amount1,
        uint256 sharesBurned
    );
    event Swap(
        address indexed sender,
        uint256 amountIn,
        uint256 amountOut,
        address[] path,
        address indexed to
    );
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event PausedSet(bool paused);

    constructor(address wqms_) {
        require(wqms_ != address(0), "AMM: zero WQMS");
        WQMS = IWQMS(wqms_);
        owner = msg.sender;
    }

    /// @notice Only WQMS may send native QMS here (during withdraw/unwrap).
    receive() external payable {
        require(msg.sender == address(WQMS), "AMM: use addLiquidityETH/swap");
    }

    modifier nonReentrant() {
        require(_lock == 1, "AMM: reentrant call");
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "AMM: not owner");
        _;
    }

    modifier whenNotPaused() {
        require(!paused, "AMM: paused");
        _;
    }

    modifier ensure(uint256 deadline) {
        require(deadline >= block.timestamp, "AMM: expired deadline");
        _;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "AMM: zero address");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    // ------------------------------------------------------------------
    // Pool helpers / views
    // ------------------------------------------------------------------

    function sortTokens(address tokenA, address tokenB)
        public
        pure
        returns (address token0, address token1)
    {
        require(tokenA != tokenB, "AMM: identical tokens");
        require(tokenA != address(0) && tokenB != address(0), "AMM: zero token");
        (token0, token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
    }

    function poolIdFor(address tokenA, address tokenB) public pure returns (bytes32) {
        (address token0, address token1) = sortTokens(tokenA, tokenB);
        return keccak256(abi.encodePacked(token0, token1));
    }

    /// @notice Reserves in the order the tokens were passed in.
    function getReserves(address tokenA, address tokenB)
        public
        view
        returns (uint256 reserveA, uint256 reserveB)
    {
        (address token0, ) = sortTokens(tokenA, tokenB);
        Pool storage pool = pools[poolIdFor(tokenA, tokenB)];
        (reserveA, reserveB) = tokenA == token0
            ? (pool.reserve0, pool.reserve1)
            : (pool.reserve1, pool.reserve0);
    }

    function sharesOf(address tokenA, address tokenB, address account)
        external
        view
        returns (uint256)
    {
        return shares[poolIdFor(tokenA, tokenB)][account];
    }

    function totalSharesOf(address tokenA, address tokenB) external view returns (uint256) {
        return pools[poolIdFor(tokenA, tokenB)].totalShares;
    }

    /// @notice Equivalent amount of B for `amountA` at the current ratio.
    function quote(uint256 amountA, uint256 reserveA, uint256 reserveB)
        public
        pure
        returns (uint256 amountB)
    {
        require(amountA > 0, "AMM: zero amount");
        require(reserveA > 0 && reserveB > 0, "AMM: no liquidity");
        amountB = (amountA * reserveB) / reserveA;
    }

    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut)
        public
        pure
        returns (uint256 amountOut)
    {
        require(amountIn > 0, "AMM: zero amount in");
        require(reserveIn > 0 && reserveOut > 0, "AMM: no liquidity");
        uint256 amountInWithFee = amountIn * 997; // 0.3% fee stays in the pool
        uint256 numerator = amountInWithFee * reserveOut;
        uint256 denominator = reserveIn * 1000 + amountInWithFee;
        amountOut = numerator / denominator;
    }

    /// @notice Chained quotes along a path (2 tokens, or multi-hop).
    function getAmountsOut(uint256 amountIn, address[] calldata path)
        public
        view
        returns (uint256[] memory amounts)
    {
        require(path.length >= 2, "AMM: path too short");
        amounts = new uint256[](path.length);
        amounts[0] = amountIn;
        for (uint256 i = 0; i < path.length - 1; i++) {
            (uint256 reserveIn, uint256 reserveOut) = getReserves(path[i], path[i + 1]);
            amounts[i + 1] = getAmountOut(amounts[i], reserveIn, reserveOut);
        }
    }

    // ------------------------------------------------------------------
    // Liquidity
    // ------------------------------------------------------------------

    function addLiquidity(
        address tokenA,
        address tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    )
        external
        nonReentrant
        whenNotPaused
        ensure(deadline)
        returns (uint256 amountA, uint256 amountB, uint256 sharesMinted)
    {
        (amountA, amountB) = _optimalAmounts(
            tokenA, tokenB, amountADesired, amountBDesired, amountAMin, amountBMin
        );
        _safeTransferFrom(tokenA, msg.sender, address(this), amountA);
        _safeTransferFrom(tokenB, msg.sender, address(this), amountB);
        sharesMinted = _mintShares(tokenA, tokenB, amountA, amountB, to);
    }

    /// @notice Add liquidity with native QMS + one ERC-20 token.
    /// msg.value is the desired QMS amount; any excess is refunded.
    function addLiquidityETH(
        address token,
        uint256 amountTokenDesired,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    )
        external
        payable
        nonReentrant
        whenNotPaused
        ensure(deadline)
        returns (uint256 amountToken, uint256 amountETH, uint256 sharesMinted)
    {
        (amountToken, amountETH) = _optimalAmounts(
            token, address(WQMS), amountTokenDesired, msg.value, amountTokenMin, amountETHMin
        );
        _safeTransferFrom(token, msg.sender, address(this), amountToken);
        WQMS.deposit{value: amountETH}();
        sharesMinted = _mintShares(token, address(WQMS), amountToken, amountETH, to);
        if (msg.value > amountETH) {
            (bool ok, ) = msg.sender.call{value: msg.value - amountETH}("");
            require(ok, "AMM: refund failed");
        }
    }

    function removeLiquidity(
        address tokenA,
        address tokenB,
        uint256 sharesToBurn,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    )
        external
        nonReentrant
        ensure(deadline)
        returns (uint256 amountA, uint256 amountB)
    {
        (amountA, amountB) = _burnShares(tokenA, tokenB, sharesToBurn, msg.sender);
        require(amountA >= amountAMin, "AMM: insufficient A amount");
        require(amountB >= amountBMin, "AMM: insufficient B amount");
        _safeTransfer(tokenA, to, amountA);
        _safeTransfer(tokenB, to, amountB);
    }

    /// @notice Remove liquidity from a token/WQMS pool, receiving native QMS.
    function removeLiquidityETH(
        address token,
        uint256 sharesToBurn,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    )
        external
        nonReentrant
        ensure(deadline)
        returns (uint256 amountToken, uint256 amountETH)
    {
        (amountToken, amountETH) = _burnShares(token, address(WQMS), sharesToBurn, msg.sender);
        require(amountToken >= amountTokenMin, "AMM: insufficient token amount");
        require(amountETH >= amountETHMin, "AMM: insufficient ETH amount");
        _safeTransfer(token, to, amountToken);
        WQMS.withdraw(amountETH);
        (bool ok, ) = to.call{value: amountETH}("");
        require(ok, "AMM: native transfer failed");
    }

    // ------------------------------------------------------------------
    // Swaps
    // ------------------------------------------------------------------

    function swapExactETHForTokens(
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    )
        external
        payable
        nonReentrant
        whenNotPaused
        ensure(deadline)
        returns (uint256[] memory amounts)
    {
        require(path.length >= 2 && path[0] == address(WQMS), "AMM: path must start with WQMS");
        amounts = getAmountsOut(msg.value, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "AMM: insufficient output");
        WQMS.deposit{value: msg.value}();
        _swap(amounts, path);
        _safeTransfer(path[path.length - 1], to, amounts[amounts.length - 1]);
        emit Swap(msg.sender, msg.value, amounts[amounts.length - 1], path, to);
    }

    function swapExactTokensForETH(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    )
        external
        nonReentrant
        whenNotPaused
        ensure(deadline)
        returns (uint256[] memory amounts)
    {
        require(
            path.length >= 2 && path[path.length - 1] == address(WQMS),
            "AMM: path must end with WQMS"
        );
        amounts = getAmountsOut(amountIn, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "AMM: insufficient output");
        _safeTransferFrom(path[0], msg.sender, address(this), amountIn);
        _swap(amounts, path);
        uint256 amountETH = amounts[amounts.length - 1];
        WQMS.withdraw(amountETH);
        (bool ok, ) = to.call{value: amountETH}("");
        require(ok, "AMM: native transfer failed");
        emit Swap(msg.sender, amountIn, amountETH, path, to);
    }

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    )
        external
        nonReentrant
        whenNotPaused
        ensure(deadline)
        returns (uint256[] memory amounts)
    {
        amounts = getAmountsOut(amountIn, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "AMM: insufficient output");
        _safeTransferFrom(path[0], msg.sender, address(this), amountIn);
        _swap(amounts, path);
        _safeTransfer(path[path.length - 1], to, amounts[amounts.length - 1]);
        emit Swap(msg.sender, amountIn, amounts[amounts.length - 1], path, to);
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    /// @dev Uniswap V2 optimal-amount logic. On an empty pool the desired
    /// amounts set the initial price.
    function _optimalAmounts(
        address tokenA,
        address tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin
    ) internal view returns (uint256 amountA, uint256 amountB) {
        require(amountADesired > 0 && amountBDesired > 0, "AMM: zero desired amount");
        (uint256 reserveA, uint256 reserveB) = getReserves(tokenA, tokenB);
        if (reserveA == 0 && reserveB == 0) {
            (amountA, amountB) = (amountADesired, amountBDesired);
        } else {
            uint256 amountBOptimal = quote(amountADesired, reserveA, reserveB);
            if (amountBOptimal <= amountBDesired) {
                require(amountBOptimal >= amountBMin, "AMM: insufficient B amount");
                (amountA, amountB) = (amountADesired, amountBOptimal);
            } else {
                uint256 amountAOptimal = quote(amountBDesired, reserveB, reserveA);
                require(amountAOptimal <= amountADesired, "AMM: optimal A exceeds desired");
                require(amountAOptimal >= amountAMin, "AMM: insufficient A amount");
                (amountA, amountB) = (amountAOptimal, amountBDesired);
            }
        }
        require(amountA >= amountAMin && amountB >= amountBMin, "AMM: below minimum");
    }

    /// @dev Tokens must already be in this contract. Updates reserves and
    /// mints shares; creates the pool on first use.
    function _mintShares(
        address tokenA,
        address tokenB,
        uint256 amountA,
        uint256 amountB,
        address to
    ) internal returns (uint256 sharesMinted) {
        require(to != address(0), "AMM: zero recipient");
        (address token0, address token1) = sortTokens(tokenA, tokenB);
        bytes32 poolId = keccak256(abi.encodePacked(token0, token1));
        Pool storage pool = pools[poolId];
        (uint256 amount0, uint256 amount1) =
            tokenA == token0 ? (amountA, amountB) : (amountB, amountA);

        if (!pool.exists) {
            pool.token0 = token0;
            pool.token1 = token1;
            pool.exists = true;
            emit PoolCreated(poolId, token0, token1);
        }

        if (pool.totalShares == 0) {
            uint256 liquidity = _sqrt(amount0 * amount1);
            require(liquidity > MINIMUM_LIQUIDITY, "AMM: insufficient initial liquidity");
            sharesMinted = liquidity - MINIMUM_LIQUIDITY;
            shares[poolId][DEAD] += MINIMUM_LIQUIDITY;
            pool.totalShares = liquidity;
        } else {
            uint256 shares0 = (amount0 * pool.totalShares) / pool.reserve0;
            uint256 shares1 = (amount1 * pool.totalShares) / pool.reserve1;
            sharesMinted = shares0 < shares1 ? shares0 : shares1;
            require(sharesMinted > 0, "AMM: insufficient liquidity minted");
            pool.totalShares += sharesMinted;
        }

        pool.reserve0 += amount0;
        pool.reserve1 += amount1;
        shares[poolId][to] += sharesMinted;
        emit LiquidityAdded(poolId, msg.sender, amount0, amount1, sharesMinted);
    }

    /// @dev Burns the caller's shares and updates reserves. Caller sends
    /// the returned amounts out (so ETH unwrapping can interleave).
    function _burnShares(
        address tokenA,
        address tokenB,
        uint256 sharesToBurn,
        address provider
    ) internal returns (uint256 amountA, uint256 amountB) {
        require(sharesToBurn > 0, "AMM: zero shares");
        (address token0, ) = sortTokens(tokenA, tokenB);
        bytes32 poolId = poolIdFor(tokenA, tokenB);
        Pool storage pool = pools[poolId];
        require(pool.exists, "AMM: pool does not exist");
        require(shares[poolId][provider] >= sharesToBurn, "AMM: insufficient shares");

        uint256 amount0 = (sharesToBurn * pool.reserve0) / pool.totalShares;
        uint256 amount1 = (sharesToBurn * pool.reserve1) / pool.totalShares;
        require(amount0 > 0 && amount1 > 0, "AMM: insufficient liquidity burned");

        shares[poolId][provider] -= sharesToBurn;
        pool.totalShares -= sharesToBurn;
        pool.reserve0 -= amount0;
        pool.reserve1 -= amount1;

        (amountA, amountB) = tokenA == token0 ? (amount0, amount1) : (amount1, amount0);
        emit LiquidityRemoved(poolId, provider, amount0, amount1, sharesToBurn);
    }

    /// @dev Applies pre-computed amounts hop by hop. Input tokens must
    /// already be in this contract; the final output stays here for the
    /// caller to forward (or unwrap). Intermediate outputs never leave.
    function _swap(uint256[] memory amounts, address[] calldata path) internal {
        for (uint256 i = 0; i < path.length - 1; i++) {
            address tokenIn = path[i];
            address tokenOut = path[i + 1];
            (address token0, ) = sortTokens(tokenIn, tokenOut);
            Pool storage pool = pools[poolIdFor(tokenIn, tokenOut)];
            require(pool.exists, "AMM: pool does not exist");
            if (tokenIn == token0) {
                pool.reserve0 += amounts[i];
                pool.reserve1 -= amounts[i + 1];
            } else {
                pool.reserve1 += amounts[i];
                pool.reserve0 -= amounts[i + 1];
            }
        }
    }

    function _safeTransfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory data) =
            token.call(abi.encodeWithSelector(IERC20Minimal.transfer.selector, to, amount));
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "AMM: transfer failed");
    }

    function _safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(
            abi.encodeWithSelector(IERC20Minimal.transferFrom.selector, from, to, amount)
        );
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "AMM: transferFrom failed");
    }

    function _sqrt(uint256 y) internal pure returns (uint256 z) {
        if (y > 3) {
            z = y;
            uint256 x = y / 2 + 1;
            while (x < z) {
                z = x;
                x = (y / x + x) / 2;
            }
        } else if (y != 0) {
            z = 1;
        }
    }
}
