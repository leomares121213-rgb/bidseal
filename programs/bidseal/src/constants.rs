//! Protocol constants and PDA seeds for BidSeal.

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
