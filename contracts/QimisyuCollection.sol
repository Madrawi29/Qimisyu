// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title QimisyuCollection
/// @notice ERC-721 collection with paid native-QMS mint, allowlist (Merkle) and
/// public phases, an optional scheduled mint start, per-wallet limit, and
/// ERC-2981 royalties. No external
/// dependencies. Built for QMS Testnet: PREVRANDAO is 0 there, so nothing in
/// this contract uses on-chain randomness; reveal/metadata ordering must be
/// handled off-chain (commit-reveal) by the creator.

interface IERC721Receiver {
    function onERC721Received(address operator, address from, uint256 tokenId, bytes calldata data)
        external
        returns (bytes4);
}

contract QimisyuCollection {
    // --- ERC-721 metadata ---
    string public name;
    string public symbol;
    string private _baseURI;

    // --- Ownership of the contract ---
    address public owner;
    address public treasury;

    // --- Mint configuration ---
    uint256 public immutable maxSupply;
    uint256 public mintPrice; // in wei (native QMS)
    uint256 public maxPerWallet;
    uint256 public totalMinted;
    bool public paused;
    /// @notice Unix timestamp when public/allowlist mint may begin.
    /// Zero means no schedule: mint is governed by phase/paused alone.
    /// The owner can move or clear it with setMintStartsAt.
    uint256 public mintStartsAt;

    enum Phase {
        Closed,
        Allowlist,
        Public
    }
    Phase public phase;
    bytes32 public allowlistRoot; // Merkle root of keccak256(abi.encodePacked(account)) leaves

    // --- Royalties (ERC-2981) ---
    address public royaltyReceiver;
    uint256 public royaltyBps; // basis points, capped at 2000 (20%)

    // --- ERC-721 state ---
    mapping(uint256 => address) private _owners;
    mapping(address => uint256) private _balances;
    mapping(uint256 => address) private _tokenApprovals;
    mapping(address => mapping(address => bool)) private _operatorApprovals;
    mapping(address => uint256) public mintedPerWallet;

    uint256 private _reentrancyStatus = 1;

    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event Approval(address indexed owner, address indexed approved, uint256 indexed tokenId);
    event ApprovalForAll(address indexed owner, address indexed operator, bool approved);
    event Minted(address indexed minter, uint256 quantity, uint256 firstTokenId, uint256 paid);
    event PhaseChanged(Phase phase);
    event PausedChanged(bool paused);
    event MintStartsAtChanged(uint256 mintStartsAt);
    event Withdrawn(address indexed to, uint256 amount);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    modifier nonReentrant() {
        require(_reentrancyStatus == 1, "reentrant call");
        _reentrancyStatus = 2;
        _;
        _reentrancyStatus = 1;
    }

    constructor(
        string memory name_,
        string memory symbol_,
        uint256 maxSupply_,
        uint256 mintPrice_,
        uint256 maxPerWallet_,
        address royaltyReceiver_,
        uint256 royaltyBps_,
        address treasury_
    ) {
        require(maxSupply_ > 0, "maxSupply is zero");
        require(maxPerWallet_ > 0, "maxPerWallet is zero");
        require(royaltyBps_ <= 2000, "royalty too high");
        name = name_;
        symbol = symbol_;
        maxSupply = maxSupply_;
        mintPrice = mintPrice_;
        maxPerWallet = maxPerWallet_;
        royaltyReceiver = royaltyReceiver_ == address(0) ? msg.sender : royaltyReceiver_;
        royaltyBps = royaltyBps_;
        treasury = treasury_ == address(0) ? msg.sender : treasury_;
        owner = msg.sender;
        phase = Phase.Closed;
    }

    // ------------------------------------------------------------------ mint

    /// @notice Mint `quantity` tokens. During the allowlist phase, `proof`
    /// must be a Merkle proof for msg.sender against `allowlistRoot`
    /// (sorted-pair hashing, leaf = keccak256(abi.encodePacked(account))).
    /// During the public phase pass an empty proof.
    function mint(uint256 quantity, bytes32[] calldata proof) external payable nonReentrant {
        require(!paused, "paused");
        require(phase != Phase.Closed, "mint is closed");
        require(mintStartsAt == 0 || block.timestamp >= mintStartsAt, "mint not started");
        require(quantity > 0, "quantity is zero");
        require(totalMinted + quantity <= maxSupply, "exceeds max supply");
        require(mintedPerWallet[msg.sender] + quantity <= maxPerWallet, "exceeds per-wallet limit");
        if (phase == Phase.Allowlist) {
            require(_verifyAllowlist(msg.sender, proof), "not on allowlist");
        }
        uint256 cost = mintPrice * quantity;
        require(msg.value >= cost, "insufficient payment");

        uint256 firstTokenId = totalMinted + 1;
        mintedPerWallet[msg.sender] += quantity;
        totalMinted += quantity;
        for (uint256 i = 0; i < quantity; i++) {
            uint256 tokenId = firstTokenId + i;
            _owners[tokenId] = msg.sender;
            emit Transfer(address(0), msg.sender, tokenId);
        }
        _balances[msg.sender] += quantity;
        emit Minted(msg.sender, quantity, firstTokenId, cost);

        if (msg.value > cost) {
            _sendNative(msg.sender, msg.value - cost);
        }
    }

    /// @notice Owner reserve mint (giveaways, team allocation). Free.
    function reserveMint(address to, uint256 quantity) external onlyOwner nonReentrant {
        require(to != address(0), "zero address");
        require(quantity > 0, "quantity is zero");
        require(totalMinted + quantity <= maxSupply, "exceeds max supply");
        uint256 firstTokenId = totalMinted + 1;
        totalMinted += quantity;
        for (uint256 i = 0; i < quantity; i++) {
            uint256 tokenId = firstTokenId + i;
            _owners[tokenId] = to;
            emit Transfer(address(0), to, tokenId);
        }
        _balances[to] += quantity;
        emit Minted(to, quantity, firstTokenId, 0);
    }

    function _verifyAllowlist(address account, bytes32[] calldata proof) internal view returns (bool) {
        bytes32 leaf = keccak256(abi.encodePacked(account));
        bytes32 node = leaf;
        for (uint256 i = 0; i < proof.length; i++) {
            bytes32 sibling = proof[i];
            node = node < sibling
                ? keccak256(abi.encodePacked(node, sibling))
                : keccak256(abi.encodePacked(sibling, node));
        }
        return node == allowlistRoot;
    }

    /// @notice Withdraw mint proceeds to the treasury.
    function withdraw() external onlyOwner nonReentrant {
        uint256 amount = address(this).balance;
        require(amount > 0, "nothing to withdraw");
        emit Withdrawn(treasury, amount);
        _sendNative(treasury, amount);
    }

    function _sendNative(address to, uint256 amount) internal {
        (bool ok, ) = payable(to).call{value: amount}("");
        require(ok, "native transfer failed");
    }

    // ------------------------------------------------------------- ERC-721

    function balanceOf(address account) public view returns (uint256) {
        require(account != address(0), "zero address");
        return _balances[account];
    }

    function ownerOf(uint256 tokenId) public view returns (address) {
        address tokenOwner = _owners[tokenId];
        require(tokenOwner != address(0), "nonexistent token");
        return tokenOwner;
    }

    function totalSupply() public view returns (uint256) {
        return totalMinted;
    }

    /// @notice Enumerable-lite: token ids are sequential from 1.
    function tokenByIndex(uint256 index) public view returns (uint256) {
        require(index < totalMinted, "index out of bounds");
        return index + 1;
    }

    function tokenOfOwnerByIndex(address account, uint256 index) public view returns (uint256) {
        require(index < _balances[account], "index out of bounds");
        uint256 seen = 0;
        for (uint256 tokenId = 1; tokenId <= totalMinted; tokenId++) {
            if (_owners[tokenId] == account) {
                if (seen == index) return tokenId;
                seen++;
            }
        }
        revert("index out of bounds");
    }

    function approve(address to, uint256 tokenId) public {
        address tokenOwner = ownerOf(tokenId);
        require(to != tokenOwner, "approve to current owner");
        require(msg.sender == tokenOwner || _operatorApprovals[tokenOwner][msg.sender], "not authorized");
        _tokenApprovals[tokenId] = to;
        emit Approval(tokenOwner, to, tokenId);
    }

    function getApproved(uint256 tokenId) public view returns (address) {
        require(_owners[tokenId] != address(0), "nonexistent token");
        return _tokenApprovals[tokenId];
    }

    function setApprovalForAll(address operator, bool approved) public {
        require(operator != msg.sender, "approve to self");
        _operatorApprovals[msg.sender][operator] = approved;
        emit ApprovalForAll(msg.sender, operator, approved);
    }

    function isApprovedForAll(address account, address operator) public view returns (bool) {
        return _operatorApprovals[account][operator];
    }

    function transferFrom(address from, address to, uint256 tokenId) public {
        require(_isAuthorized(from, msg.sender, tokenId), "not authorized");
        _transfer(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId) public {
        safeTransferFrom(from, to, tokenId, "");
    }

    function safeTransferFrom(address from, address to, uint256 tokenId, bytes memory data) public {
        require(_isAuthorized(from, msg.sender, tokenId), "not authorized");
        _transfer(from, to, tokenId);
        require(_checkReceiver(from, to, tokenId, data), "receiver rejected");
    }

    function _isAuthorized(address from, address spender, uint256 tokenId) internal view returns (bool) {
        address tokenOwner = ownerOf(tokenId);
        require(from == tokenOwner, "from is not owner");
        return spender == tokenOwner || _tokenApprovals[tokenId] == spender
            || _operatorApprovals[tokenOwner][spender];
    }

    function _transfer(address from, address to, uint256 tokenId) internal {
        require(to != address(0), "zero address");
        require(ownerOf(tokenId) == from, "from is not owner");
        delete _tokenApprovals[tokenId];
        _balances[from] -= 1;
        _balances[to] += 1;
        _owners[tokenId] = to;
        emit Transfer(from, to, tokenId);
    }

    function _checkReceiver(address from, address to, uint256 tokenId, bytes memory data)
        internal
        returns (bool)
    {
        if (to.code.length == 0) return true;
        try IERC721Receiver(to).onERC721Received(msg.sender, from, tokenId, data) returns (bytes4 retval) {
            return retval == IERC721Receiver.onERC721Received.selector;
        } catch {
            return false;
        }
    }

    function tokenURI(uint256 tokenId) public view returns (string memory) {
        require(_owners[tokenId] != address(0), "nonexistent token");
        if (bytes(_baseURI).length == 0) return "";
        return string(abi.encodePacked(_baseURI, _toString(tokenId), ".json"));
    }

    function baseURI() public view returns (string memory) {
        return _baseURI;
    }

    function _toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp = value;
        uint256 digits = 0;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(buffer);
    }

    // ------------------------------------------------------------- ERC-2981

    function royaltyInfo(uint256, uint256 salePrice) public view returns (address, uint256) {
        return (royaltyReceiver, (salePrice * royaltyBps) / 10_000);
    }

    // --------------------------------------------------------------- ERC-165

    function supportsInterface(bytes4 interfaceId) public pure returns (bool) {
        return interfaceId == 0x01ffc9a7 // ERC-165
            || interfaceId == 0x80ac58cd // ERC-721
            || interfaceId == 0x5b5e139f // ERC-721 Metadata
            || interfaceId == 0x780e9d63 // ERC-721 Enumerable
            || interfaceId == 0x2a55205a; // ERC-2981
    }

    // ------------------------------------------------------------ admin

    function setPhase(Phase phase_) external onlyOwner {
        phase = phase_;
        emit PhaseChanged(phase_);
    }

    function setAllowlistRoot(bytes32 root) external onlyOwner {
        allowlistRoot = root;
    }

    function setMintPrice(uint256 mintPrice_) external onlyOwner {
        mintPrice = mintPrice_;
    }

    function setMaxPerWallet(uint256 maxPerWallet_) external onlyOwner {
        require(maxPerWallet_ > 0, "maxPerWallet is zero");
        maxPerWallet = maxPerWallet_;
    }

    function setBaseURI(string calldata baseURI_) external onlyOwner {
        _baseURI = baseURI_;
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedChanged(paused_);
    }

    /// @notice Schedule (or reschedule/clear) when mint may begin.
    /// A future timestamp keeps mint closed on-chain even in Public phase,
    /// so frontends can list the collection as an upcoming drop and it
    /// becomes mintable automatically once chain time reaches it. Zero
    /// clears the schedule; if the phase is already Public, mint opens
    /// immediately.
    function setMintStartsAt(uint256 mintStartsAt_) external onlyOwner {
        mintStartsAt = mintStartsAt_;
        emit MintStartsAtChanged(mintStartsAt_);
    }

    function setRoyalty(address receiver, uint256 bps) external onlyOwner {
        require(receiver != address(0), "zero address");
        require(bps <= 2000, "royalty too high");
        royaltyReceiver = receiver;
        royaltyBps = bps;
    }

    function setTreasury(address treasury_) external onlyOwner {
        require(treasury_ != address(0), "zero address");
        treasury = treasury_;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "zero address");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }
}
