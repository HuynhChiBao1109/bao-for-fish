// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721Enumerable} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

/// @title BaoFish - the NFT collection of the "Bao for Fish" game
/// @notice Every token is one fish. Fish are born and raised in the game (off-chain).
/// When a keeper wants to own a fish on-chain, the game server signs a "mint voucher"
/// for that fish and the keeper's wallet submits it here ("lazy minting"): the keeper
/// pays the gas, and the server never has to send a transaction.
/// @dev The token id equals the fish's id in the game database, and the fish's DNA
/// (`genes`) is stored on-chain forever. Vouchers are EIP-712 typed data, so a
/// signature is only valid for this contract on this chain.
contract BaoFish is ERC721Enumerable, EIP712, AccessControl {
    /// @notice A permission slip, signed off-chain by the game server, to mint one fish.
    /// @param to The wallet that will receive the fish.
    /// @param tokenId The fish's id in the game database; it becomes the NFT's token id.
    /// @param genes The fish's 256-bit DNA.
    /// @param deadline Unix time (seconds) after which the voucher can no longer be used.
    struct MintVoucher {
        address to;
        uint256 tokenId;
        uint256 genes;
        uint256 deadline;
    }

    /// @notice Accounts with this role may sign mint vouchers (the game server's key).
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    /// @notice EIP-712 type hash of {MintVoucher}; off-chain signers must use the same type string.
    bytes32 public constant MINT_VOUCHER_TYPEHASH =
        keccak256("MintVoucher(address to,uint256 tokenId,uint256 genes,uint256 deadline)");

    /// @notice The DNA of each minted fish. It is written once, at mint, and never changes.
    /// @dev Returns 0 for a token that was never minted; use `ownerOf` to check existence.
    mapping(uint256 tokenId => uint256 genes) public genesOf;

    /// @dev Prefix of every token URI, e.g. "https://api.example.com/api/v1/metadata/fish/".
    string private _baseTokenURI;

    /// @notice A fish was minted to `to`.
    event FishMinted(address indexed to, uint256 indexed tokenId, uint256 genes);

    /// @notice The admin changed the metadata base URI.
    event BaseURIUpdated(string newBaseURI);

    /// @notice The voucher's deadline has passed.
    error VoucherExpired();

    /// @notice The signature is malformed, or was not made by an account holding MINTER_ROLE
    /// for exactly this voucher, this contract and this chain.
    error InvalidSigner();

    /// @notice The admin and the minter must be real (non-zero) addresses.
    error ZeroAddress();

    /// @notice Deploys the collection.
    /// @param admin Receives DEFAULT_ADMIN_ROLE: may grant/revoke roles and change the base URI.
    /// @param minter Receives MINTER_ROLE: the address of the key the game server signs vouchers with.
    /// @param baseTokenURI Metadata URL prefix; `tokenURI(id)` returns this prefix followed by the id.
    constructor(
        address admin,
        address minter,
        string memory baseTokenURI
    ) ERC721("Bao for Fish", "BAOFISH") EIP712("BaoFish", "1") {
        if (admin == address(0) || minter == address(0)) revert ZeroAddress();

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);

        _baseTokenURI = baseTokenURI;
        emit BaseURIUpdated(baseTokenURI);
    }

    /// @notice Mints the fish described by `voucher` to `voucher.to`.
    /// @dev Anyone may send this transaction (the keeper today, a gas-paying relayer
    /// later); the fish always goes to `voucher.to`, never to the sender.
    ///
    /// Reverts with:
    /// - {VoucherExpired} if the current block time is later than `voucher.deadline`;
    /// - {InvalidSigner} if `signature` is not a valid signature of this exact voucher
    ///   by an account that currently holds MINTER_ROLE;
    /// - `ERC721InvalidSender(address(0))` if `voucher.tokenId` was already minted. Tokens
    ///   cannot be burned, so this is what makes every voucher usable only once;
    /// - `ERC721InvalidReceiver(to)` if `voucher.to` is the zero address or a contract
    ///   that cannot receive NFTs.
    /// @param voucher The mint voucher issued by the game server.
    /// @param signature The server's 65-byte EIP-712 signature (r, s, v) over the voucher.
    function mintWithVoucher(MintVoucher calldata voucher, bytes calldata signature) external {
        if (block.timestamp > voucher.deadline) revert VoucherExpired();

        (address signer, ECDSA.RecoverError recoverError, ) = ECDSA.tryRecoverCalldata(
            _hashVoucher(voucher),
            signature
        );
        if (recoverError != ECDSA.RecoverError.NoError || !hasRole(MINTER_ROLE, signer)) {
            revert InvalidSigner();
        }

        genesOf[voucher.tokenId] = voucher.genes;
        _safeMint(voucher.to, voucher.tokenId);

        emit FishMinted(voucher.to, voucher.tokenId, voucher.genes);
    }

    /// @notice Changes the prefix used to build every token's metadata URL.
    /// @dev Only DEFAULT_ADMIN_ROLE. Affects all tokens at once, existing and future.
    /// @param newBaseURI The new prefix; it should end with "/".
    function setBaseURI(string calldata newBaseURI) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _baseTokenURI = newBaseURI;
        emit BaseURIUpdated(newBaseURI);
    }

    /// @notice Returns the exact 32-byte value a minter must sign for `voucher`.
    /// @dev This is the full EIP-712 digest: keccak256(0x1901 . domainSeparator . structHash),
    /// where "." joins the bytes.
    /// It lets an off-chain signer written in any language check that it hashes vouchers
    /// the same way this contract does. It does not check the deadline or any signature.
    /// @param voucher The voucher to hash.
    /// @return The EIP-712 digest of `voucher` for this contract on this chain.
    function hashVoucher(MintVoucher calldata voucher) external view returns (bytes32) {
        return _hashVoucher(voucher);
    }

    /// @notice Tells other contracts and apps which standard interfaces this contract
    /// implements (ERC-721, its Metadata and Enumerable extensions, AccessControl, ERC-165).
    /// @param interfaceId The ERC-165 interface id to query.
    /// @return True if the interface is supported.
    function supportsInterface(
        bytes4 interfaceId
    ) public view override(ERC721Enumerable, AccessControl) returns (bool) {
        return super.supportsInterface(interfaceId);
    }

    /// @dev Used by ERC721.tokenURI, which returns `_baseURI()` followed by the decimal token id.
    function _baseURI() internal view override returns (string memory) {
        return _baseTokenURI;
    }

    /// @dev EIP-712 digest of a voucher: the struct hash combined with this contract's domain
    /// (name "BaoFish", version "1", chain id, contract address).
    function _hashVoucher(MintVoucher calldata voucher) private view returns (bytes32) {
        return
            _hashTypedDataV4(
                keccak256(
                    abi.encode(
                        MINT_VOUCHER_TYPEHASH,
                        voucher.to,
                        voucher.tokenId,
                        voucher.genes,
                        voucher.deadline
                    )
                )
            );
    }
}
