/**
 * ABIs used by the frontend. Only the functions QIMISYU calls are listed.
 *
 * QimisyuAMM (contracts/QimisyuAMM.sol): QIMISYU's own constant-product
 * AMM. Native-QMS functions keep Uniswap V2 ETH naming
 * (swapExactETHForTokens, addLiquidityETH, ...); paths use WQMS for QMS.
 */
export const qimisyuAmmAbi = [
  { type: "function", name: "WQMS", inputs: [], outputs: [{ name: "", type: "address" }], stateMutability: "view" },
  {
    type: "function", name: "getAmountsOut",
    inputs: [{ name: "amountIn", type: "uint256" }, { name: "path", type: "address[]" }],
    outputs: [{ name: "amounts", type: "uint256[]" }], stateMutability: "view",
  },
  {
    type: "function", name: "getReserves",
    inputs: [{ name: "tokenA", type: "address" }, { name: "tokenB", type: "address" }],
    outputs: [{ name: "reserveA", type: "uint256" }, { name: "reserveB", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function", name: "sharesOf",
    inputs: [
      { name: "tokenA", type: "address" }, { name: "tokenB", type: "address" },
      { name: "account", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }], stateMutability: "view",
  },
  {
    type: "function", name: "totalSharesOf",
    inputs: [{ name: "tokenA", type: "address" }, { name: "tokenB", type: "address" }],
    outputs: [{ name: "", type: "uint256" }], stateMutability: "view",
  },
  {
    type: "function", name: "swapExactETHForTokens",
    inputs: [
      { name: "amountOutMin", type: "uint256" }, { name: "path", type: "address[]" },
      { name: "to", type: "address" }, { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amounts", type: "uint256[]" }], stateMutability: "payable",
  },
  {
    type: "function", name: "swapExactTokensForETH",
    inputs: [
      { name: "amountIn", type: "uint256" }, { name: "amountOutMin", type: "uint256" },
      { name: "path", type: "address[]" }, { name: "to", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amounts", type: "uint256[]" }], stateMutability: "nonpayable",
  },
  {
    type: "function", name: "swapExactTokensForTokens",
    inputs: [
      { name: "amountIn", type: "uint256" }, { name: "amountOutMin", type: "uint256" },
      { name: "path", type: "address[]" }, { name: "to", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amounts", type: "uint256[]" }], stateMutability: "nonpayable",
  },
  {
    type: "function", name: "addLiquidityETH",
    inputs: [
      { name: "token", type: "address" }, { name: "amountTokenDesired", type: "uint256" },
      { name: "amountTokenMin", type: "uint256" }, { name: "amountETHMin", type: "uint256" },
      { name: "to", type: "address" }, { name: "deadline", type: "uint256" },
    ],
    outputs: [
      { name: "amountToken", type: "uint256" }, { name: "amountETH", type: "uint256" },
      { name: "sharesMinted", type: "uint256" },
    ],
    stateMutability: "payable",
  },
  {
    type: "function", name: "removeLiquidityETH",
    inputs: [
      { name: "token", type: "address" }, { name: "sharesToBurn", type: "uint256" },
      { name: "amountTokenMin", type: "uint256" }, { name: "amountETHMin", type: "uint256" },
      { name: "to", type: "address" }, { name: "deadline", type: "uint256" },
    ],
    outputs: [
      { name: "amountToken", type: "uint256" }, { name: "amountETH", type: "uint256" },
    ],
    stateMutability: "nonpayable",
  },
] as const;

/** QimisyuTestToken: tUSDC / tUSDT with a public hourly faucet. */
export const qimisyuTestTokenAbi = [
  { type: "function", name: "faucet", inputs: [], outputs: [], stateMutability: "nonpayable" },
  {
    type: "function", name: "lastFaucetClaim",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }], stateMutability: "view",
  },
] as const;

export const erc20Abi = [
  {
    type: "function",
    name: "balanceOf",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "allowance",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "approve",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "decimals",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "symbol",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
  },
] as const;

/** Subset of QimisyuCollection the UI calls (full ABI in contracts/artifacts). */
export const qimisyuCollectionAbi = [
  {
    type: "constructor",
    inputs: [
      { name: "name_", type: "string" },
      { name: "symbol_", type: "string" },
      { name: "maxSupply_", type: "uint256" },
      { name: "mintPrice_", type: "uint256" },
      { name: "maxPerWallet_", type: "uint256" },
      { name: "royaltyReceiver_", type: "address" },
      { name: "royaltyBps_", type: "uint256" },
      { name: "treasury_", type: "address" },
    ],
    stateMutability: "nonpayable",
  },
  { type: "function", name: "setPhase", inputs: [{ name: "phase_", type: "uint8" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "setBaseURI", inputs: [{ name: "baseURI_", type: "string" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "totalMinted", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "maxSupply", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "mintPrice", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "maxPerWallet", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "phase", inputs: [], outputs: [{ name: "", type: "uint8" }], stateMutability: "view" },
  { type: "function", name: "paused", inputs: [], outputs: [{ name: "", type: "bool" }], stateMutability: "view" },
  {
    type: "function",
    name: "balanceOf",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "tokenOfOwnerByIndex",
    inputs: [
      { name: "account", type: "address" },
      { name: "index", type: "uint256" },
    ],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "ownerOf",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "mint",
    inputs: [
      { name: "quantity", type: "uint256" },
      { name: "proof", type: "bytes32[]" },
    ],
    outputs: [],
    stateMutability: "payable",
  },
  {
    type: "function",
    name: "setApprovalForAll",
    inputs: [
      { name: "operator", type: "address" },
      { name: "approved", type: "bool" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "isApprovedForAll",
    inputs: [
      { name: "account", type: "address" },
      { name: "operator", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view",
  },
] as const;

/** Subset of QimisyuMarketplace the UI calls. */
export const qimisyuMarketplaceAbi = [
  {
    type: "function",
    name: "listings",
    inputs: [
      { name: "", type: "address" },
      { name: "", type: "uint256" },
    ],
    outputs: [
      { name: "seller", type: "address" },
      { name: "price", type: "uint256" },
      { name: "active", type: "bool" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "list",
    inputs: [
      { name: "collection", type: "address" },
      { name: "tokenId", type: "uint256" },
      { name: "price", type: "uint256" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "cancelListing",
    inputs: [
      { name: "collection", type: "address" },
      { name: "tokenId", type: "uint256" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "buy",
    inputs: [
      { name: "collection", type: "address" },
      { name: "tokenId", type: "uint256" },
    ],
    outputs: [],
    stateMutability: "payable",
  },
  {
    type: "function",
    name: "makeOffer",
    inputs: [
      { name: "collection", type: "address" },
      { name: "tokenId", type: "uint256" },
    ],
    outputs: [],
    stateMutability: "payable",
  },
  {
    type: "function",
    name: "cancelOffer",
    inputs: [
      { name: "collection", type: "address" },
      { name: "tokenId", type: "uint256" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "acceptOffer",
    inputs: [
      { name: "collection", type: "address" },
      { name: "tokenId", type: "uint256" },
      { name: "buyer", type: "address" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
] as const;
