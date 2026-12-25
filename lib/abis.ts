/**
 * ABIs used by the frontend.
 *
 * QWAP router ABI: taken from the verified QwapRouter contract on QMSScan
 * (Blockscout getabi, checked 2026-12-21). Important quirks vs Uniswap V2:
 *  - the wrapped-native getter is `WQMS()`, NOT `WETH()` (WETH() reverts);
 *  - swap function names keep the ETH naming: swapExactETHForTokens,
 *    swapExactTokensForETH, swapExactTokensForTokens, getAmountsOut.
 * Only the functions QIMISYU calls are listed here.
 */
export const qwapRouterAbi = [
  {
    type: "function",
    name: "WQMS",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "factory",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getAmountsOut",
    inputs: [
      { name: "amountIn", type: "uint256" },
      { name: "path", type: "address[]" },
    ],
    outputs: [{ name: "amounts", type: "uint256[]" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "swapExactETHForTokens",
    inputs: [
      { name: "amountOutMin", type: "uint256" },
      { name: "path", type: "address[]" },
      { name: "to", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amounts", type: "uint256[]" }],
    stateMutability: "payable",
  },
  {
    type: "function",
    name: "swapExactTokensForETH",
    inputs: [
      { name: "amountIn", type: "uint256" },
      { name: "amountOutMin", type: "uint256" },
      { name: "path", type: "address[]" },
      { name: "to", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amounts", type: "uint256[]" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "swapExactTokensForTokens",
    inputs: [
      { name: "amountIn", type: "uint256" },
      { name: "amountOutMin", type: "uint256" },
      { name: "path", type: "address[]" },
      { name: "to", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amounts", type: "uint256[]" }],
    stateMutability: "nonpayable",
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

/**
 * QimisyuCollection functions the UI calls (full ABI in contracts/artifacts).
 * Signatures checked against contracts/QimisyuCollection.sol: `phase` is the
 * Phase enum as uint8 (0 Closed, 1 Allowlist, 2 Public), `mint` takes an
 * allowlist Merkle proof (empty array in the public phase), and
 * `royaltyInfo` is ERC-2981 (receiver, amount).
 */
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
  { type: "function", name: "name", inputs: [], outputs: [{ name: "", type: "string" }], stateMutability: "view" },
  { type: "function", name: "symbol", inputs: [], outputs: [{ name: "", type: "string" }], stateMutability: "view" },
  { type: "function", name: "owner", inputs: [], outputs: [{ name: "", type: "address" }], stateMutability: "view" },
  { type: "function", name: "setPhase", inputs: [{ name: "phase_", type: "uint8" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "setMintPrice", inputs: [{ name: "mintPrice_", type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "setMaxPerWallet", inputs: [{ name: "maxPerWallet_", type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "setBaseURI", inputs: [{ name: "baseURI_", type: "string" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "setPaused", inputs: [{ name: "paused_", type: "bool" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "setMintStartsAt", inputs: [{ name: "mintStartsAt_", type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  {
    type: "function",
    name: "setRoyalty",
    inputs: [
      { name: "receiver", type: "address" },
      { name: "bps", type: "uint256" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  { type: "function", name: "withdraw", inputs: [], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "totalSupply", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "totalMinted", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "baseURI", inputs: [], outputs: [{ name: "", type: "string" }], stateMutability: "view" },
  {
    type: "function",
    name: "tokenURI",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "royaltyInfo",
    inputs: [
      { name: "tokenId", type: "uint256" },
      { name: "salePrice", type: "uint256" },
    ],
    outputs: [
      { name: "receiver", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    stateMutability: "view",
  },
  { type: "function", name: "maxSupply", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "mintPrice", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "maxPerWallet", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "phase", inputs: [], outputs: [{ name: "", type: "uint8" }], stateMutability: "view" },
  { type: "function", name: "paused", inputs: [], outputs: [{ name: "", type: "bool" }], stateMutability: "view" },
  { type: "function", name: "mintStartsAt", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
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
  {
    type: "function",
    name: "offers",
    inputs: [
      { name: "", type: "address" },
      { name: "", type: "uint256" },
      { name: "", type: "address" },
    ],
    outputs: [
      { name: "amount", type: "uint256" },
      { name: "active", type: "bool" },
    ],
    stateMutability: "view",
  },
  {
    type: "event",
    name: "Listed",
    inputs: [
      { name: "collection", type: "address", indexed: true },
      { name: "tokenId", type: "uint256", indexed: true },
      { name: "seller", type: "address", indexed: true },
      { name: "price", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Sold",
    inputs: [
      { name: "collection", type: "address", indexed: true },
      { name: "tokenId", type: "uint256", indexed: true },
      { name: "seller", type: "address", indexed: true },
      { name: "buyer", type: "address", indexed: false },
      { name: "price", type: "uint256", indexed: false },
      { name: "fee", type: "uint256", indexed: false },
      { name: "royalty", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Cancelled",
    inputs: [
      { name: "collection", type: "address", indexed: true },
      { name: "tokenId", type: "uint256", indexed: true },
      { name: "seller", type: "address", indexed: true },
    ],
  },
  {
    type: "event",
    name: "OfferMade",
    inputs: [
      { name: "collection", type: "address", indexed: true },
      { name: "tokenId", type: "uint256", indexed: true },
      { name: "buyer", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "OfferAccepted",
    inputs: [
      { name: "collection", type: "address", indexed: true },
      { name: "tokenId", type: "uint256", indexed: true },
      { name: "seller", type: "address", indexed: true },
      { name: "buyer", type: "address", indexed: false },
      { name: "amount", type: "uint256", indexed: false },
      { name: "fee", type: "uint256", indexed: false },
      { name: "royalty", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "OfferCancelled",
    inputs: [
      { name: "collection", type: "address", indexed: true },
      { name: "tokenId", type: "uint256", indexed: true },
      { name: "buyer", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
    ],
  },
] as const;

/**
 * QimisyuProfiles — username + avatar registry, live on QMS Testnet since
 * 2026-12-23 (see QIMISYU_CONTRACTS.profiles in lib/config.ts). Names are
 * unique case-insensitively; renaming releases the old name.
 */
export const qimisyuProfilesAbi = [
  {
    type: "function",
    name: "setProfile",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "name",
        type: "string"
      },
      {
        name: "avatar",
        type: "string"
      }
    ],
    outputs: []
  },
  {
    type: "function",
    name: "getProfile",
    stateMutability: "view",
    inputs: [
      {
        name: "user",
        type: "address"
      }
    ],
    outputs: [
      {
        name: "name",
        type: "string"
      },
      {
        name: "avatar",
        type: "string"
      }
    ]
  },
  {
    type: "function",
    name: "resolveName",
    stateMutability: "view",
    inputs: [
      {
        name: "name",
        type: "string"
      }
    ],
    outputs: [
      {
        name: "",
        type: "address"
      }
    ]
  },
  {
    type: "function",
    name: "hasProfile",
    stateMutability: "view",
    inputs: [
      {
        name: "user",
        type: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "bool"
      }
    ]
  },
  {
    type: "function",
    name: "nameOf",
    stateMutability: "view",
    inputs: [
      {
        name: "user",
        type: "address"
      }
    ],
    outputs: [
      {
        name: "",
        type: "string"
      }
    ]
  },
  {
    type: "function",
    name: "owner",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "address"
      }
    ]
  },
  {
    type: "function",
    name: "paused",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "bool"
      }
    ]
  },
  {
    type: "function",
    name: "setPaused",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "paused_",
        type: "bool"
      }
    ],
    outputs: []
  },
  {
    type: "function",
    name: "transferOwnership",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "newOwner",
        type: "address"
      }
    ],
    outputs: []
  },
  {
    type: "function",
    name: "MIN_NAME_LENGTH",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "uint256"
      }
    ]
  },
  {
    type: "function",
    name: "MAX_NAME_LENGTH",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "uint256"
      }
    ]
  },
  {
    type: "function",
    name: "MAX_AVATAR_LENGTH",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "",
        type: "uint256"
      }
    ]
  },
  {
    type: "event",
    name: "ProfileUpdated",
    inputs: [
      {
        name: "user",
        type: "address",
        indexed: true
      },
      {
        name: "name",
        type: "string",
        indexed: false
      },
      {
        name: "avatar",
        type: "string",
        indexed: false
      }
    ]
  },
  {
    type: "event",
    name: "OwnershipTransferred",
    inputs: [
      {
        name: "previousOwner",
        type: "address",
        indexed: true
      },
      {
        name: "newOwner",
        type: "address",
        indexed: true
      }
    ]
  },
  {
    type: "event",
    name: "Paused",
    inputs: [
      {
        name: "account",
        type: "address",
        indexed: true
      }
    ]
  },
  {
    type: "event",
    name: "Unpaused",
    inputs: [
      {
        name: "account",
        type: "address",
        indexed: true
      }
    ]
  }
] as const;

/**
 * QimisyuRegistry — on-chain directory of collections (contracts/
 * QimisyuRegistry.sol). Registration is permissionless but bound to the
 * collection's owner(); `featured` is curated by the registry owner only.
 * Name/symbol are intentionally not stored here — read them from the
 * collection contract itself. Not deployed yet: the address comes from
 * NEXT_PUBLIC_QIMISYU_REGISTRY (see QIMISYU_CONTRACTS.registry).
 */
const registryEntryComponents = [
  { name: "collection", type: "address" },
  { name: "registrant", type: "address" },
  { name: "description", type: "string" },
  { name: "bannerURI", type: "string" },
  { name: "featured", type: "bool" },
  { name: "registeredAt", type: "uint256" },
] as const;

export const qimisyuRegistryAbi = [
  { type: "function", name: "owner", inputs: [], outputs: [{ name: "", type: "address" }], stateMutability: "view" },
  {
    type: "function",
    name: "register",
    inputs: [
      { name: "collection", type: "address" },
      { name: "description", type: "string" },
      { name: "bannerURI", type: "string" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "updateMetadata",
    inputs: [
      { name: "collection", type: "address" },
      { name: "description", type: "string" },
      { name: "bannerURI", type: "string" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "setFeatured",
    inputs: [
      { name: "collection", type: "address" },
      { name: "featured", type: "bool" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  { type: "function", name: "totalCollections", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  {
    type: "function",
    name: "isRegistered",
    inputs: [{ name: "collection", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getCollection",
    inputs: [{ name: "collection", type: "address" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        internalType: "struct QimisyuRegistry.CollectionEntry",
        components: registryEntryComponents,
      },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getCollections",
    inputs: [
      { name: "offset", type: "uint256" },
      { name: "limit", type: "uint256" },
    ],
    outputs: [
      {
        name: "",
        type: "tuple[]",
        internalType: "struct QimisyuRegistry.CollectionEntry[]",
        components: registryEntryComponents,
      },
    ],
    stateMutability: "view",
  },
  {
    type: "event",
    name: "CollectionRegistered",
    inputs: [
      { name: "collection", type: "address", indexed: true },
      { name: "registrant", type: "address", indexed: true },
      { name: "description", type: "string", indexed: false },
      { name: "bannerURI", type: "string", indexed: false },
    ],
  },
  {
    type: "event",
    name: "CollectionUpdated",
    inputs: [
      { name: "collection", type: "address", indexed: true },
      { name: "description", type: "string", indexed: false },
      { name: "bannerURI", type: "string", indexed: false },
    ],
  },
  {
    type: "event",
    name: "FeaturedChanged",
    inputs: [
      { name: "collection", type: "address", indexed: true },
      { name: "featured", type: "bool", indexed: false },
    ],
  },
] as const;
