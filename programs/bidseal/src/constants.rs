//! Protocol constants and PDA seeds for BidSeal.

use anchor_lang::prelude::{pubkey, Pubkey};

pub const TENDER_SEED: &[u8] = b"tender";
pub const BID_SEED: &[u8] = b"bid";
pub const BOND_BOX_SEED: &[u8] = b"bond_box";

/// Domain-separation prefix for sealed bid commitments (14 ASCII bytes).
pub const BID_COMMIT_DOMAIN: &[u8] = b"BIDSEAL_BID_V1";

/// Maximum trimmed UTF-8 byte length of a tender title.
pub const MAX_TITLE_LEN: usize = 64;

/// Maximum trimmed UTF-8 byte length of a tender currency code (e.g. "USD", "EUR", "USDC").
pub const MAX_CURRENCY_LEN: usize = 8;

/// Maximum blind Envelope-1 technical quality score (0..=100).
pub const MAX_TECHNICAL_SCORE: u8 = 100;

/// Minimum length, in seconds, of each tender phase: commit (creation -> `commit_deadline`),
/// blind review (`commit_deadline` -> `reveal_start`) and reveal (`reveal_start` -> `reveal_deadline`).
pub const MIN_PHASE_SECS: i64 = 60;

/// Maximum length, in seconds, of each tender phase (30 days), which bounds how long a bond can be locked.
pub const MAX_PHASE_SECS: i64 = 30 * 24 * 60 * 60;

/// The only SPL mint accepted for bid bonds: the devnet USDC mint (also the app's default
/// `NEXT_PUBLIC_USDC_MINT`). An issuer can no longer pick a mint whose freeze authority it
/// controls; USDC's own freeze authority remains a disclosed trust assumption.
/// Change this constant (and rebuild) for another cluster.
pub const BOND_MINT: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
