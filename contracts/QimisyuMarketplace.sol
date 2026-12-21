// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title QimisyuMarketplace
/// @notice Non-custodial NFT marketplace for QMS Testnet. Listings stay in the
/// seller's wallet (marketplace needs ERC-721 approval); offers are escrowed
/// in native QMS on-chain — deliberately not off-chain signatures, so a
/// future post-quantum account migration on QMS does not break open offers.
/// Marketplace fee defaults to 2% (200 bps), configurable by the owner with a
/// 10% cap. Creator royalties are honoured via ERC-2981 when the collection
/// supports it, capped at 20% of the sale price.

interface IERC721Minimal {
    function ownerOf(uint256 tokenId) external view returns (address);
    function getApproved(uint256 tokenId) external view returns (address);
    function isApprovedForAll(address owner, address operator) external view returns (bool);
    function safeTransferFrom(address from, address to, uint256 tokenId) external;
}

interface IERC2981Minimal {
    function royaltyInfo(uint256 tokenId, uint256 salePrice) external view returns (address, uint256);
}

interface IERC165Minimal {
    function supportsInterface(bytes4 interfaceId) external view returns (bool);
}

contract QimisyuMarketplace {
    address public owner;
    address public feeRecipient;
    uint256 public feeBps = 200; // 2%
    uint256 public constant MAX_FEE_BPS = 1000; // 10%
    uint256 public constant MAX_ROYALTY_BPS = 2000; // 20% of sale price
    bool public paused;

    struct Listing {
        address seller;
        uint256 price;
        bool active;
    }

    struct Offer {
        uint256 amount;
        bool active;
    }

    // collection => tokenId => listing
    mapping(address => mapping(uint256 => Listing)) public listings;
    // collection => tokenId => buyer => offer (escrowed)
    mapping(address => mapping(uint256 => mapping(address => Offer))) public offers;

    uint256 private _reentrancyStatus = 1;

    event Listed(address indexed collection, uint256 indexed tokenId, address indexed seller, uint256 price);
    event Sold(
        address indexed collection,
        uint256 indexed tokenId,
        address indexed seller,
        address buyer,
        uint256 price,
        uint256 fee,
        uint256 royalty
    );
    event Cancelled(address indexed collection, uint256 indexed tokenId, address indexed seller);
    event OfferMade(address indexed collection, uint256 indexed tokenId, address indexed buyer, uint256 amount);
    event OfferAccepted(
        address indexed collection,
        uint256 indexed tokenId,
        address indexed seller,
        address buyer,
        uint256 amount,
        uint256 fee,
        uint256 royalty
    );
    event OfferCancelled(address indexed collection, uint256 indexed tokenId, address indexed buyer, uint256 amount);
    event FeeUpdated(uint256 feeBps, address feeRecipient);
    event PausedChanged(bool paused);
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

    modifier notPaused() {
        require(!paused, "paused");
        _;
    }

    constructor(address feeRecipient_) {
        owner = msg.sender;
        feeRecipient = feeRecipient_ == address(0) ? msg.sender : feeRecipient_;
    }

    // -------------------------------------------------------------- listing

    function list(address collection, uint256 tokenId, uint256 price) external notPaused {
        require(price > 0, "price is zero");
        IERC721Minimal nft = IERC721Minimal(collection);
        require(nft.ownerOf(tokenId) == msg.sender, "not token owner");
        require(_isApproved(nft, msg.sender, tokenId), "marketplace not approved");
        listings[collection][tokenId] = Listing({seller: msg.sender, price: price, active: true});
        emit Listed(collection, tokenId, msg.sender, price);
    }

    function cancelListing(address collection, uint256 tokenId) external {
        Listing memory listing = listings[collection][tokenId];
        require(listing.active, "not listed");
        require(listing.seller == msg.sender, "not seller");
        delete listings[collection][tokenId];
        emit Cancelled(collection, tokenId, msg.sender);
    }

    function buy(address collection, uint256 tokenId) external payable nonReentrant notPaused {
        Listing memory listing = listings[collection][tokenId];
        require(listing.active, "not listed");
        require(msg.sender != listing.seller, "seller cannot buy");
        require(msg.value >= listing.price, "insufficient payment");

        // Effects first.
        delete listings[collection][tokenId];

        IERC721Minimal nft = IERC721Minimal(collection);
        require(nft.ownerOf(tokenId) == listing.seller, "seller no longer owns token");

        (uint256 fee, uint256 royalty, address royaltyReceiver) = _split(collection, tokenId, listing.price);
        uint256 sellerProceeds = listing.price - fee - royalty;

        nft.safeTransferFrom(listing.seller, msg.sender, tokenId);
        _sendNative(feeRecipient, fee);
        if (royalty > 0 && royaltyReceiver != address(0)) _sendNative(royaltyReceiver, royalty);
        _sendNative(listing.seller, sellerProceeds);
        if (msg.value > listing.price) _sendNative(msg.sender, msg.value - listing.price);

        emit Sold(collection, tokenId, listing.seller, msg.sender, listing.price, fee, royalty);
    }

    // ---------------------------------------------------------------- offers

    /// @notice Escrow a native-QMS offer for one item. Replacing an existing
    /// offer refunds the previous escrow.
    function makeOffer(address collection, uint256 tokenId) external payable nonReentrant notPaused {
        require(msg.value > 0, "offer is zero");
        // Token must exist.
        IERC721Minimal(collection).ownerOf(tokenId);
        Offer memory previous = offers[collection][tokenId][msg.sender];
        offers[collection][tokenId][msg.sender] = Offer({amount: msg.value, active: true});
        emit OfferMade(collection, tokenId, msg.sender, msg.value);
        if (previous.active && previous.amount > 0) {
            _sendNative(msg.sender, previous.amount);
        }
    }

    function cancelOffer(address collection, uint256 tokenId) external nonReentrant {
        Offer memory offer = offers[collection][tokenId][msg.sender];
        require(offer.active, "no active offer");
        delete offers[collection][tokenId][msg.sender];
        emit OfferCancelled(collection, tokenId, msg.sender, offer.amount);
        _sendNative(msg.sender, offer.amount);
    }

    function acceptOffer(address collection, uint256 tokenId, address buyer)
        external
        nonReentrant
        notPaused
    {
        Offer memory offer = offers[collection][tokenId][buyer];
        require(offer.active, "no active offer");
        IERC721Minimal nft = IERC721Minimal(collection);
        require(nft.ownerOf(tokenId) == msg.sender, "not token owner");
        require(_isApproved(nft, msg.sender, tokenId), "marketplace not approved");

        // Effects first: clear offer and any listing for this token.
        delete offers[collection][tokenId][buyer];
        if (listings[collection][tokenId].active) {
            delete listings[collection][tokenId];
        }

        (uint256 fee, uint256 royalty, address royaltyReceiver) = _split(collection, tokenId, offer.amount);
        uint256 sellerProceeds = offer.amount - fee - royalty;

        nft.safeTransferFrom(msg.sender, buyer, tokenId);
        _sendNative(feeRecipient, fee);
        if (royalty > 0 && royaltyReceiver != address(0)) _sendNative(royaltyReceiver, royalty);
        _sendNative(msg.sender, sellerProceeds);

        emit OfferAccepted(collection, tokenId, msg.sender, buyer, offer.amount, fee, royalty);
    }

    // --------------------------------------------------------------- helpers

    function _isApproved(IERC721Minimal nft, address tokenOwner, uint256 tokenId) internal view returns (bool) {
        return nft.isApprovedForAll(tokenOwner, address(this)) || nft.getApproved(tokenId) == address(this);
    }

    function _split(address collection, uint256 tokenId, uint256 price)
        internal
        view
        returns (uint256 fee, uint256 royalty, address royaltyReceiver)
    {
        fee = (price * feeBps) / 10_000;
        royalty = 0;
        royaltyReceiver = address(0);
        try IERC165Minimal(collection).supportsInterface(0x2a55205a) returns (bool supported) {
            if (supported) {
                try IERC2981Minimal(collection).royaltyInfo(tokenId, price) returns (
                    address receiver, uint256 amount
                ) {
                    uint256 cap = (price * MAX_ROYALTY_BPS) / 10_000;
                    royalty = amount > cap ? cap : amount;
                    royaltyReceiver = receiver;
                    if (royaltyReceiver == address(0)) royalty = 0;
                } catch {}
            }
        } catch {}
        // Fee + royalty can never exceed the price (caps above guarantee it,
        // but keep the invariant explicit).
        if (fee + royalty > price) {
            royalty = price - fee;
        }
    }

    function _sendNative(address to, uint256 amount) internal {
        if (amount == 0) return;
        (bool ok, ) = payable(to).call{value: amount}("");
        require(ok, "native transfer failed");
    }

    /// @notice Quote the fee/royalty split for a hypothetical sale (UI helper).
    function quoteSplit(address collection, uint256 tokenId, uint256 price)
        external
        view
        returns (uint256 fee, uint256 royalty, uint256 sellerProceeds)
    {
        address royaltyReceiver;
        (fee, royalty, royaltyReceiver) = _split(collection, tokenId, price);
        sellerProceeds = price - fee - royalty;
    }

    // ----------------------------------------------------------------- admin

    function setFee(uint256 feeBps_, address feeRecipient_) external onlyOwner {
        require(feeBps_ <= MAX_FEE_BPS, "fee too high");
        require(feeRecipient_ != address(0), "zero address");
        feeBps = feeBps_;
        feeRecipient = feeRecipient_;
        emit FeeUpdated(feeBps_, feeRecipient_);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedChanged(paused_);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "zero address");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }
}
