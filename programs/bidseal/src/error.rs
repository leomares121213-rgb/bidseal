//! Named on-chain error codes for BidSeal.
//! Each message is written in plain language so public verifiers and UIs can display it directly.

use anchor_lang::prelude::*;

#[error_code]
pub enum BidSealError {
    #[msg("Tender title must be 1 to 64 bytes after trimming.")]
    InvalidTitle,

    #[msg("Currency code must be 1 to 8 bytes after trimming.")]
    InvalidCurrency,

    #[msg("The independent auditor cannot be the same account as the tender issuer.")]
    AuditorCannotBeIssuer,

    #[msg("Published requirements hash cannot be empty.")]
    EmptyRequirementsHash,

    #[msg("Invalid schedule: commit deadline must be in the future, reveal start >= commit deadline, and reveal deadline > reveal start.")]
    InvalidSchedule,

    #[msg("Minimum bid bound cannot exceed maximum bid bound.")]
    InvalidAmountBounds,

    #[msg("Technical score and minimum threshold must be between 0 and 100.")]
    InvalidTechnicalScore,

    #[msg("Bonded tenders require a bond amount greater than zero.")]
    InvalidBondAmount,

    #[msg("This tender is no longer active.")]
    TenderNotActive,

    #[msg("The sealed-bid commit window has closed; late bids are rejected.")]
    CommitWindowClosed,

    #[msg("Insiders (the tender issuer and independent auditor) cannot submit bids.")]
    InsiderCannotBid,

    #[msg("Bid commitment hash cannot be empty.")]
    InvalidCommitment,

    #[msg("Technical proposal hash cannot be empty.")]
    InvalidTechnicalHash,

    #[msg("This tender requires a refundable bid bond; use commit_bonded_bid.")]
    BondRequired,

    #[msg("This tender is records-only and does not lock a bid bond.")]
    NotBondedTender,

    #[msg("Disqualification is permanently locked once the reveal phase starts (Two-Envelope rule).")]
    CannotDisqualifyAfterRevealStart,

    #[msg("Technical scoring is permanently locked once the reveal phase starts (Two-Envelope rule).")]
    CannotScoreAfterRevealStart,

    #[msg("This bid is not in Committed status.")]
    BidNotCommitted,

    #[msg("Disqualification reason hash cannot be empty.")]
    EmptyReasonHash,

    #[msg("Technical score evidence hash cannot be empty.")]
    EmptyEvidenceHash,

    #[msg("Issuer must propose disqualification before the auditor can confirm it.")]
    DisqualificationNotProposed,

    #[msg("Auditor reason hash does not match the issuer's proposed disqualification reason.")]
    ReasonHashMismatch,

    #[msg("Issuer must propose a technical score before the auditor can confirm it.")]
    TechnicalScoreNotProposed,

    #[msg("Auditor score or evidence hash does not match the issuer's proposed blind score.")]
    TechnicalScoreMismatch,

    #[msg("The reveal window has not opened yet; bids remain cryptographically sealed.")]
    RevealNotOpen,

    #[msg("The reveal window has closed.")]
    RevealWindowClosed,

    #[msg("This bidder was technically disqualified before financial bids were opened.")]
    BidderDisqualified,

    #[msg("This bid has already been revealed.")]
    AlreadyRevealed,

    #[msg("Bid amount must be greater than zero.")]
    InvalidBidAmount,

    #[msg("Commitment mismatch: revealed amount, proposal hash, or salt does not match the sealed hash.")]
    CommitmentMismatch,

    #[msg("The reveal window is still open; wait until reveal_deadline to finalize.")]
    RevealStillOpen,

    #[msg("This tender is not finalized yet.")]
    TenderNotFinalized,

    #[msg("This bid's bond has already been settled.")]
    BondAlreadySettled,

    #[msg("Bond can only be reclaimed by bidders who revealed honestly or were disqualified before reveal.")]
    BondNotClaimable,

    #[msg("Only unrevealed committed bids can be forfeited or slashed after finalization.")]
    BidNotUnrevealed,

    #[msg("A tender cannot be cancelled once at least one sealed bid has been submitted.")]
    CannotCancelWithBids,

    #[msg("Arithmetic overflow.")]
    MathOverflow,

    #[msg("Only the tender issuer can perform this action.")]
    UnauthorizedIssuer,

    #[msg("Only the independent auditor can perform this action.")]
    UnauthorizedAuditor,

    #[msg("Only the tender's authorized Pollar relayer can submit managed Google-account actions.")]
    UnauthorizedRelayer,

    #[msg("Bidder's personal deposit box does not hold the required refundable bid bond yet.")]
    BondBoxInsufficient,

    // No longer returned: `reveal_bid` is permissionless (the sealed preimage binds the
    // bidder). Kept so that every later error code keeps its number.
    #[msg("Only the bidder (or the authorized relayer for a managed Google account) can reveal this bid.")]
    UnauthorizedRevealSigner,

    // ---- Codes added by the pre-deploy security fixes (appended; never reorder) ----
    #[msg("This bid's technical score was already co-signed by the issuer and the auditor; it is final.")]
    TechnicalScoreAlreadyConfirmed,

    #[msg("Each phase (commit, blind review, reveal) must last at least 60 seconds and at most 30 days.")]
    InvalidWindowLength,

    #[msg("Bid bonds must use the program's supported bond mint (devnet USDC).")]
    UnsupportedBondMint,

    #[msg("This bidder already has a sealed bid in this tender.")]
    BidAlreadyCommitted,
}
