// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title QimisyuProfiles
/// @notice On-chain profile registry for QIMISYU on QMS Testnet: each address
/// can claim one unique username (case-insensitive) plus an avatar string
/// (e.g. an image URL or IPFS CID). Renaming releases the old name so anyone
/// can claim it. No external dependencies.
contract QimisyuProfiles {
    address public owner;
    bool public paused;

    uint256 public constant MIN_NAME_LENGTH = 3;
    uint256 public constant MAX_NAME_LENGTH = 20;
    uint256 public constant MAX_AVATAR_LENGTH = 512;

    struct Profile {
        string name;
        string avatar;
    }

    mapping(address => Profile) private _profiles;
    /// @dev keccak256(lowercase name) -> owning address (zero = unclaimed).
    mapping(bytes32 => address) private _nameOwner;

    event ProfileUpdated(address indexed user, string name, string avatar);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Paused(address indexed account);
    event Unpaused(address indexed account);

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    constructor() {
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    /// @notice Set (or update) the caller's profile. The name must be 3-20
    /// characters of [a-zA-Z0-9_] and unique case-insensitively; claiming a
    /// new name releases the caller's previous name. Re-setting the same
    /// name (any case) only updates the display casing and avatar.
    /// @param name Username to claim, stored with the casing given.
    /// @param avatar Free-form avatar string (URL/CID), at most 512 bytes.
    function setProfile(string calldata name, string calldata avatar) external {
        require(!paused, "paused");
        require(bytes(avatar).length <= MAX_AVATAR_LENGTH, "avatar too long");
        bytes32 key = _validatedKey(name);

        address holder = _nameOwner[key];
        require(holder == address(0) || holder == msg.sender, "name taken");

        string memory oldName = _profiles[msg.sender].name;
        if (bytes(oldName).length != 0) {
            bytes32 oldKey = keccak256(bytes(_lower(oldName)));
            if (oldKey != key) {
                delete _nameOwner[oldKey];
            }
        }

        _nameOwner[key] = msg.sender;
        _profiles[msg.sender] = Profile(name, avatar);
        emit ProfileUpdated(msg.sender, name, avatar);
    }

    /// @notice Profile of `user`; both strings are empty if none is set.
    function getProfile(address user) external view returns (string memory name, string memory avatar) {
        Profile storage profile = _profiles[user];
        return (profile.name, profile.avatar);
    }

    /// @notice Address that claimed `name` (case-insensitive), or the zero
    /// address if the name is unclaimed or not a valid username.
    function resolveName(string calldata name) external view returns (address) {
        bytes memory raw = bytes(name);
        if (raw.length < MIN_NAME_LENGTH || raw.length > MAX_NAME_LENGTH) {
            return address(0);
        }
        for (uint256 i = 0; i < raw.length; i++) {
            if (!_isNameChar(raw[i])) return address(0);
        }
        return _nameOwner[keccak256(bytes(_lower(name)))];
    }

    function hasProfile(address user) external view returns (bool) {
        return bytes(_profiles[user].name).length != 0;
    }

    function nameOf(address user) external view returns (string memory) {
        return _profiles[user].name;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "zero address");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    /// @notice Pause/unpause profile updates (reads always stay available).
    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        if (paused_) {
            emit Paused(msg.sender);
        } else {
            emit Unpaused(msg.sender);
        }
    }

    /// @dev Validates the username charset/length and returns its
    /// case-insensitive registry key.
    function _validatedKey(string calldata name) internal pure returns (bytes32) {
        bytes memory raw = bytes(name);
        require(
            raw.length >= MIN_NAME_LENGTH && raw.length <= MAX_NAME_LENGTH,
            "name length 3-20"
        );
        for (uint256 i = 0; i < raw.length; i++) {
            require(_isNameChar(raw[i]), "name chars a-zA-Z0-9_");
        }
        return keccak256(bytes(_lower(name)));
    }

    function _isNameChar(bytes1 c) internal pure returns (bool) {
        return (c >= "a" && c <= "z") ||
            (c >= "A" && c <= "Z") ||
            (c >= "0" && c <= "9") ||
            c == "_";
    }

    function _lower(string memory value) internal pure returns (string memory) {
        bytes memory raw = bytes(value);
        bytes memory out = new bytes(raw.length);
        for (uint256 i = 0; i < raw.length; i++) {
            bytes1 c = raw[i];
            out[i] = (c >= "A" && c <= "Z") ? bytes1(uint8(c) + 32) : c;
        }
        return string(out);
    }
}
