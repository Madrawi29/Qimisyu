// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title QimisyuRegistry
/// @notice On-chain directory of QIMISYU NFT collections on QMS Testnet, so
/// collections created through Launch are discoverable by every user without
/// a server-side indexer: the frontend enumerates this contract instead.
///
/// Registration is permissionless but bound to ownership: only the current
/// owner() of a collection contract can register it or change its metadata,
/// so nobody can list, impersonate, or squat someone else's collection (a
/// duplicate registration would otherwise block the real owner forever).
/// Registration is NOT an endorsement — anyone can register a collection they
/// own, including junk. The `featured` flag is the curation signal and only
/// the registry owner can set it; frontends should surface featured entries
/// first and treat the rest as unvetted.
///
/// Deliberately no privileged registration path (no hardcoded "genesis"
/// entry, no registry-owner-can-register-anything): even the registry owner
/// registers a collection the same way as everyone else, from the wallet
/// that owns that collection. Name/symbol are not stored here — the frontend
/// reads them from the collection contract itself, so they cannot be faked
/// in the registry. No external dependencies.

interface IOwnableCollection {
    function owner() external view returns (address);
}

contract QimisyuRegistry {
    address public owner;

    uint256 public constant MAX_DESCRIPTION_LENGTH = 512;
    uint256 public constant MAX_BANNER_URI_LENGTH = 512;

    struct CollectionEntry {
        address collection;
        address registrant; // wallet that registered it (historical)
        string description;
        string bannerURI;
        bool featured;
        uint256 registeredAt; // block.timestamp at registration
    }

    mapping(address => CollectionEntry) private _entries;
    address[] private _collections;

    event CollectionRegistered(
        address indexed collection, address indexed registrant, string description, string bannerURI
    );
    event CollectionUpdated(address indexed collection, string description, string bannerURI);
    event FeaturedChanged(address indexed collection, bool featured);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    /// @param owner_ Registry owner (curates `featured`). Passed explicitly
    /// so a throwaway deployer never holds registry ownership, not even
    /// between deploy and a follow-up transferOwnership.
    constructor(address owner_) {
        require(owner_ != address(0), "zero address");
        owner = owner_;
        emit OwnershipTransferred(address(0), owner_);
    }

    // ----------------------------------------------------------- register

    /// @notice Register `collection` in the directory. Only the collection's
    /// current owner() can call this, and each collection registers once.
    /// New entries are never featured; the registry owner curates that.
    /// @param description Free-form collection description, at most 512 bytes.
    /// @param bannerURI Banner image string (URL/CID), at most 512 bytes.
    function register(address collection, string calldata description, string calldata bannerURI) external {
        require(!isRegistered(collection), "already registered");
        _validateMetadata(description, bannerURI);
        require(msg.sender == _collectionOwner(collection), "not collection owner");

        _entries[collection] = CollectionEntry({
            collection: collection,
            registrant: msg.sender,
            description: description,
            bannerURI: bannerURI,
            featured: false,
            registeredAt: block.timestamp
        });
        _collections.push(collection);
        emit CollectionRegistered(collection, msg.sender, description, bannerURI);
    }

    /// @notice Update a registered collection's description/banner. Only the
    /// collection's current owner() — if collection ownership moved since
    /// registration, the new owner can update and the registrant cannot.
    function updateMetadata(address collection, string calldata description, string calldata bannerURI) external {
        require(isRegistered(collection), "collection not registered");
        _validateMetadata(description, bannerURI);
        require(msg.sender == _collectionOwner(collection), "not collection owner");

        _entries[collection].description = description;
        _entries[collection].bannerURI = bannerURI;
        emit CollectionUpdated(collection, description, bannerURI);
    }

    // -------------------------------------------------------------- reads

    function totalCollections() external view returns (uint256) {
        return _collections.length;
    }

    function isRegistered(address collection) public view returns (bool) {
        return _entries[collection].collection != address(0);
    }

    /// @notice Entry for `collection`; every field is zero/empty if it is not
    /// registered (check `collection != address(0)` or isRegistered first).
    function getCollection(address collection) external view returns (CollectionEntry memory) {
        return _entries[collection];
    }

    /// @notice Page of entries in registration order. An offset past the end
    /// or a zero limit returns an empty array; a limit past the end is
    /// clamped, so `getCollections(0, totalCollections())` reads everything.
    function getCollections(uint256 offset, uint256 limit) external view returns (CollectionEntry[] memory) {
        uint256 total = _collections.length;
        if (offset >= total || limit == 0) return new CollectionEntry[](0);
        uint256 remaining = total - offset;
        uint256 count = limit < remaining ? limit : remaining;
        CollectionEntry[] memory page = new CollectionEntry[](count);
        for (uint256 i = 0; i < count; i++) {
            page[i] = _entries[_collections[offset + i]];
        }
        return page;
    }

    // -------------------------------------------------------------- admin

    /// @notice Curate the featured flag. Registry owner only; creators can
    /// never feature their own collection.
    function setFeatured(address collection, bool featured) external onlyOwner {
        require(isRegistered(collection), "collection not registered");
        _entries[collection].featured = featured;
        emit FeaturedChanged(collection, featured);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "zero address");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    // ------------------------------------------------------------ helpers

    function _validateMetadata(string calldata description, string calldata bannerURI) internal pure {
        require(bytes(description).length <= MAX_DESCRIPTION_LENGTH, "description too long");
        require(bytes(bannerURI).length <= MAX_BANNER_URI_LENGTH, "bannerURI too long");
    }

    /// @dev Current owner() of a collection contract, with a clear revert for
    /// EOAs and contracts that do not expose owner(). The call is a
    /// staticcall (view), so a hostile collection cannot reenter from it.
    function _collectionOwner(address collection) internal view returns (address) {
        require(collection != address(0), "zero address");
        require(collection.code.length > 0, "collection is not a contract");
        address collectionOwner;
        try IOwnableCollection(collection).owner() returns (address owner_) {
            collectionOwner = owner_;
        } catch {
            revert("collection has no owner()");
        }
        require(collectionOwner != address(0), "collection owner is zero address");
        return collectionOwner;
    }
}
