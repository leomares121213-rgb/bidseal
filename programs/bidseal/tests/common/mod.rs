//! Shared LiteSVM harness for the BidSeal integration tests.
//!
//! Every test loads the compiled `target/deploy/bidseal.so` (the exact artifact that gets
//! deployed), so run `anchor build` before `cargo test`.
// Each test crate uses a different subset of this shared module.
#![allow(dead_code, unused_imports, clippy::result_large_err)]

pub use {
    anchor_lang::{
        prelude::{Clock, Pubkey},
        solana_program::{
            instruction::Instruction, program_pack::Pack, system_instruction, system_program,
        },
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    anchor_spl::{
        associated_token::{self, get_associated_token_address, spl_associated_token_account},
        token::spl_token,
    },
    bidseal::{
        constants::{BID_SEED, BOND_BOX_SEED, BOND_MINT, MAX_PHASE_SECS, MIN_PHASE_SECS, TENDER_SEED},
        crypto::compute_bid_commitment,
        error::BidSealError,
        instructions::CreateTenderArgs,
        state::{Bid, BidMode, BidStatus, Tender, TenderStatus},
    },
    litesvm::{
        types::{FailedTransactionMetadata, TransactionMetadata},
        LiteSVM,
    },
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::{versioned::VersionedTransaction, InstructionError, TransactionError},
};

pub const SOL: u64 = 1_000_000_000;
pub const USDC: u64 = 1_000_000;
pub const DECIMALS: u8 = 6;
pub const START_SLOT: u64 = 1_000;
pub const START_TS: i64 = 1_800_000_000;

pub type TxResult = Result<TransactionMetadata, FailedTransactionMetadata>;

pub struct Env {
    pub svm: LiteSVM,
    pub issuer: Keypair,
    pub auditor: Keypair,
    pub mint_authority: Keypair,
    pub mint: Pubkey,
}

impl Env {
    pub fn new() -> Self {
        let mut svm = LiteSVM::new();
        let program_bytes = include_bytes!(concat!(
            env!("CARGO_TARGET_TMPDIR"),
            "/../deploy/bidseal.so"
        ));
        svm.add_program(bidseal::id(), program_bytes).unwrap();

        let mut clock = svm.get_sysvar::<Clock>();
        clock.slot = START_SLOT;
        clock.unix_timestamp = START_TS;
        svm.set_sysvar(&clock);

        let issuer = Keypair::new();
        let auditor = Keypair::new();
        let mint_authority = Keypair::new();
        for kp in [&issuer, &auditor, &mint_authority] {
            svm.airdrop(&kp.pubkey(), 10 * SOL).unwrap();
        }

        // Bonds may only use `bidseal::constants::BOND_MINT` (devnet USDC). We cannot sign for that
        // address, so build a normal test mint (authority = `mint_authority`, no freeze authority)
        // and copy its account to the allowlisted address.
        let scratch_mint = create_mint(&mut svm, &mint_authority, None);
        let mint_account = svm.get_account(&scratch_mint).expect("scratch mint");
        svm.set_account(BOND_MINT, mint_account).unwrap();
        let mint = BOND_MINT;

        Self {
            svm,
            issuer,
            auditor,
            mint_authority,
            mint,
        }
    }

    pub fn new_user(&mut self, usdc_amount: u64) -> Keypair {
        let kp = Keypair::new();
        self.svm.airdrop(&kp.pubkey(), 5 * SOL).unwrap();
        if usdc_amount > 0 {
            self.mint_usdc(&kp.pubkey(), usdc_amount);
        }
        kp
    }

    pub fn mint_usdc(&mut self, owner: &Pubkey, amount: u64) {
        let ata = get_associated_token_address(owner, &self.mint);
        let ixs = [
            spl_associated_token_account::instruction::create_associated_token_account_idempotent(
                &self.mint_authority.pubkey(),
                owner,
                &self.mint,
                &spl_token::ID,
            ),
            spl_token::instruction::mint_to(
                &spl_token::ID,
                &self.mint,
                &ata,
                &self.mint_authority.pubkey(),
                &[],
                amount,
            )
            .unwrap(),
        ];
        assert_ok(send(
            &mut self.svm,
            &ixs,
            &self.mint_authority,
            &[&self.mint_authority],
        ));
    }

    /// Balance of `ATA(owner, env.mint)` (0 when the ATA does not exist).
    pub fn token_balance(&self, owner: &Pubkey) -> u64 {
        let ata = get_associated_token_address(owner, &self.mint);
        let Some(acct) = self.svm.get_account(&ata) else {
            return 0;
        };
        spl_token::state::Account::unpack(&acct.data).unwrap().amount
    }

    /// Total supply of `env.mint` (drops when the program burns a slashed bond).
    pub fn mint_supply(&self) -> u64 {
        let acct = self.svm.get_account(&self.mint).expect("mint missing");
        spl_token::state::Mint::unpack(&acct.data).unwrap().supply
    }

    pub fn set_clock(&mut self, slot: u64, ts: i64) {
        let mut clock = self.svm.get_sysvar::<Clock>();
        clock.slot = slot;
        clock.unix_timestamp = ts;
        self.svm.set_sysvar(&clock);
    }

    pub fn advance_time(&mut self, delta_secs: i64, delta_slots: u64) {
        let mut clock = self.svm.get_sysvar::<Clock>();
        clock.unix_timestamp += delta_secs;
        clock.slot += delta_slots;
        self.svm.set_sysvar(&clock);
    }

    pub fn fetch_tender(&self, tender: &Pubkey) -> Tender {
        let acct = self.svm.get_account(tender).expect("tender account missing");
        let mut slice: &[u8] = &acct.data;
        Tender::try_deserialize(&mut slice).expect("tender deserialize")
    }

    pub fn fetch_bid(&self, bid: &Pubkey) -> Bid {
        let acct = self.svm.get_account(bid).expect("bid account missing");
        let mut slice: &[u8] = &acct.data;
        Bid::try_deserialize(&mut slice).expect("bid deserialize")
    }

    pub fn create_tender(&mut self, issuer: &Keypair, args: CreateTenderArgs) -> (Pubkey, TxResult) {
        let tender = tender_pda(&issuer.pubkey(), args.tender_id);
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::CreateTender {
                issuer: issuer.pubkey(),
                tender,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: bidseal::instruction::CreateTender { args }.data(),
        };
        let res = send(&mut self.svm, &[ix], issuer, &[issuer]);
        (tender, res)
    }

    pub fn create_bonded_tender(
        &mut self,
        issuer: &Keypair,
        args: CreateTenderArgs,
        bond_amount: u64,
    ) -> (Pubkey, Pubkey, TxResult) {
        let mint = self.mint;
        self.create_bonded_tender_with_mint(issuer, args, bond_amount, mint)
    }

    pub fn create_bonded_tender_with_mint(
        &mut self,
        issuer: &Keypair,
        args: CreateTenderArgs,
        bond_amount: u64,
        bond_mint: Pubkey,
    ) -> (Pubkey, Pubkey, TxResult) {
        let tender = tender_pda(&issuer.pubkey(), args.tender_id);
        let vault = get_associated_token_address(&tender, &bond_mint);
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::CreateBondedTender {
                issuer: issuer.pubkey(),
                tender,
                bond_mint,
                vault,
                token_program: spl_token::ID,
                associated_token_program: associated_token::ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: bidseal::instruction::CreateBondedTender { args, bond_amount }.data(),
        };
        let res = send(&mut self.svm, &[ix], issuer, &[issuer]);
        (tender, vault, res)
    }

    pub fn commit_bid(
        &mut self,
        bidder: &Keypair,
        tender: Pubkey,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
    ) -> (Pubkey, TxResult) {
        let bid = bid_pda(&tender, &bidder.pubkey());
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::CommitBid {
                bidder: bidder.pubkey(),
                tender,
                bid,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: bidseal::instruction::CommitBid {
                commitment,
                technical_hash,
            }
            .data(),
        };
        let res = send(&mut self.svm, &[ix], bidder, &[bidder]);
        (bid, res)
    }

    pub fn commit_bonded_bid(
        &mut self,
        bidder: &Keypair,
        tender: Pubkey,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
    ) -> (Pubkey, TxResult) {
        let mint = self.mint;
        self.commit_bonded_bid_with_mint(bidder, tender, commitment, technical_hash, mint)
    }

    pub fn commit_bonded_bid_with_mint(
        &mut self,
        bidder: &Keypair,
        tender: Pubkey,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
        bond_mint: Pubkey,
    ) -> (Pubkey, TxResult) {
        let bid = bid_pda(&tender, &bidder.pubkey());
        let bidder_token_account = get_associated_token_address(&bidder.pubkey(), &bond_mint);
        let vault = get_associated_token_address(&tender, &bond_mint);
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::CommitBondedBid {
                bidder: bidder.pubkey(),
                tender,
                bid,
                bond_mint,
                bidder_token_account,
                vault,
                token_program: spl_token::ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: bidseal::instruction::CommitBondedBid {
                commitment,
                technical_hash,
            }
            .data(),
        };
        let res = send(&mut self.svm, &[ix], bidder, &[bidder]);
        (bid, res)
    }

    pub fn propose_technical_score(
        &mut self,
        issuer: &Keypair,
        tender: Pubkey,
        bid: Pubkey,
        score: u8,
        evidence_hash: [u8; 32],
    ) -> TxResult {
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::ProposeTechnicalScore {
                issuer: issuer.pubkey(),
                tender,
                bid,
            }
            .to_account_metas(None),
            data: bidseal::instruction::ProposeTechnicalScore {
                score,
                evidence_hash,
            }
            .data(),
        };
        send(&mut self.svm, &[ix], issuer, &[issuer])
    }

    pub fn confirm_technical_score(
        &mut self,
        auditor: &Keypair,
        tender: Pubkey,
        bid: Pubkey,
        score: u8,
        evidence_hash: [u8; 32],
    ) -> TxResult {
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::ConfirmTechnicalScore {
                auditor: auditor.pubkey(),
                tender,
                bid,
            }
            .to_account_metas(None),
            data: bidseal::instruction::ConfirmTechnicalScore {
                score,
                evidence_hash,
            }
            .data(),
        };
        send(&mut self.svm, &[ix], auditor, &[auditor])
    }

    pub fn propose_disqualification(
        &mut self,
        issuer: &Keypair,
        tender: Pubkey,
        bid: Pubkey,
        reason_hash: [u8; 32],
    ) -> TxResult {
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::ProposeDisqualification {
                issuer: issuer.pubkey(),
                tender,
                bid,
            }
            .to_account_metas(None),
            data: bidseal::instruction::ProposeDisqualification { reason_hash }.data(),
        };
        send(&mut self.svm, &[ix], issuer, &[issuer])
    }

    pub fn confirm_disqualification(
        &mut self,
        auditor: &Keypair,
        tender: Pubkey,
        bid: Pubkey,
        reason_hash: [u8; 32],
    ) -> TxResult {
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::ConfirmDisqualification {
                auditor: auditor.pubkey(),
                tender,
                bid,
            }
            .to_account_metas(None),
            data: bidseal::instruction::ConfirmDisqualification { reason_hash }.data(),
        };
        send(&mut self.svm, &[ix], auditor, &[auditor])
    }

    pub fn commit_managed_bid(
        &mut self,
        relayer: &Keypair,
        bidder: Pubkey,
        tender: Pubkey,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
    ) -> (Pubkey, TxResult) {
        let bid = bid_pda(&tender, &bidder);
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::CommitManagedBid {
                relayer: relayer.pubkey(),
                bidder,
                tender,
                bid,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: bidseal::instruction::CommitManagedBid {
                commitment,
                technical_hash,
            }
            .data(),
        };
        let res = send(&mut self.svm, &[ix], relayer, &[relayer]);
        (bid, res)
    }

    pub fn sweep_bonded_bid(
        &mut self,
        relayer: &Keypair,
        bidder: Pubkey,
        tender: Pubkey,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
    ) -> (Pubkey, TxResult) {
        let bid = bid_pda(&tender, &bidder);
        let bond_box = bond_box_pda(&tender, &bidder);
        let bond_box_ata = get_associated_token_address(&bond_box, &self.mint);
        let vault = get_associated_token_address(&tender, &self.mint);
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::SweepBondedBid {
                relayer: relayer.pubkey(),
                bidder,
                tender,
                bid,
                bond_box,
                bond_box_ata,
                bond_mint: self.mint,
                vault,
                token_program: spl_token::ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: bidseal::instruction::SweepBondedBid {
                commitment,
                technical_hash,
            }
            .data(),
        };
        let res = send(&mut self.svm, &[ix], relayer, &[relayer]);
        (bid, res)
    }

    pub fn reveal_bid(
        &mut self,
        bidder: &Keypair,
        tender: Pubkey,
        amount: u64,
        proposal_hash: [u8; 32],
        salt: [u8; 32],
    ) -> TxResult {
        self.reveal_bid_with_signer(bidder, bidder.pubkey(), tender, amount, proposal_hash, salt)
    }

    pub fn reveal_bid_with_signer(
        &mut self,
        signer: &Keypair,
        bidder: Pubkey,
        tender: Pubkey,
        amount: u64,
        proposal_hash: [u8; 32],
        salt: [u8; 32],
    ) -> TxResult {
        let bid = bid_pda(&tender, &bidder);
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::RevealBid {
                signer: signer.pubkey(),
                bidder,
                tender,
                bid,
            }
            .to_account_metas(None),
            data: bidseal::instruction::RevealBid {
                amount,
                proposal_hash,
                salt,
            }
            .data(),
        };
        send(&mut self.svm, &[ix], signer, &[signer])
    }

    pub fn finalize_tender(&mut self, caller: &Keypair, tender: Pubkey) -> TxResult {
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::FinalizeTender {
                caller: caller.pubkey(),
                tender,
            }
            .to_account_metas(None),
            data: bidseal::instruction::FinalizeTender {}.data(),
        };
        send(&mut self.svm, &[ix], caller, &[caller])
    }

    pub fn claim_bond(&mut self, payer: &Keypair, bidder: Pubkey, tender: Pubkey) -> TxResult {
        let mint = self.mint;
        self.claim_bond_with_mint(payer, bidder, tender, mint)
    }

    pub fn claim_bond_with_mint(
        &mut self,
        payer: &Keypair,
        bidder: Pubkey,
        tender: Pubkey,
        bond_mint: Pubkey,
    ) -> TxResult {
        let bid = bid_pda(&tender, &bidder);
        let vault = get_associated_token_address(&tender, &bond_mint);
        let bidder_token_account = get_associated_token_address(&bidder, &bond_mint);
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::ClaimBond {
                payer: payer.pubkey(),
                bidder,
                tender,
                bid,
                bond_mint,
                vault,
                bidder_token_account,
                token_program: spl_token::ID,
                associated_token_program: associated_token::ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
            data: bidseal::instruction::ClaimBond {}.data(),
        };
        send(&mut self.svm, &[ix], payer, &[payer])
    }

    pub fn mark_unrevealed(&mut self, caller: &Keypair, tender: Pubkey, bid: Pubkey) -> TxResult {
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::MarkUnrevealed {
                caller: caller.pubkey(),
                tender,
                bid,
            }
            .to_account_metas(None),
            data: bidseal::instruction::MarkUnrevealed {}.data(),
        };
        send(&mut self.svm, &[ix], caller, &[caller])
    }

    /// Permissionless slash of an unrevealed bid's bond (any `payer`); the bond is burned.
    pub fn slash_unrevealed_bond(&mut self, payer: &Keypair, tender: Pubkey, bid: Pubkey) -> TxResult {
        let vault = get_associated_token_address(&tender, &self.mint);
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::SlashUnrevealedBond {
                payer: payer.pubkey(),
                tender,
                bid,
                bond_mint: self.mint,
                vault,
                token_program: spl_token::ID,
            }
            .to_account_metas(None),
            data: bidseal::instruction::SlashUnrevealedBond {}.data(),
        };
        send(&mut self.svm, &[ix], payer, &[payer])
    }

    pub fn cancel_tender(&mut self, issuer: &Keypair, tender: Pubkey) -> TxResult {
        let ix = Instruction {
            program_id: bidseal::id(),
            accounts: bidseal::accounts::CancelTender {
                issuer: issuer.pubkey(),
                tender,
            }
            .to_account_metas(None),
            data: bidseal::instruction::CancelTender {}.data(),
        };
        send(&mut self.svm, &[ix], issuer, &[issuer])
    }

    /// Creates `ATA(owner, env.mint)` (idempotent), paid by `payer`.
    pub fn create_ata(&mut self, payer: &Keypair, owner: &Pubkey) {
        let ix = spl_associated_token_account::instruction::create_associated_token_account_idempotent(
            &payer.pubkey(),
            owner,
            &self.mint,
            &spl_token::ID,
        );
        assert_ok(send(&mut self.svm, &[ix], payer, &[payer]));
    }
}

/// Creates a fresh SPL mint (6 decimals) at a random address and returns it.
pub fn create_mint(svm: &mut LiteSVM, authority: &Keypair, freeze_authority: Option<&Pubkey>) -> Pubkey {
    let mint = Keypair::new();
    let rent = svm.minimum_balance_for_rent_exemption(spl_token::state::Mint::LEN);
    let ixs = [
        system_instruction::create_account(
            &authority.pubkey(),
            &mint.pubkey(),
            rent,
            spl_token::state::Mint::LEN as u64,
            &spl_token::ID,
        ),
        spl_token::instruction::initialize_mint2(
            &spl_token::ID,
            &mint.pubkey(),
            &authority.pubkey(),
            freeze_authority,
            DECIMALS,
        )
        .unwrap(),
    ];
    assert_ok(send(svm, &ixs, authority, &[authority, &mint]));
    mint.pubkey()
}

pub fn tender_pda(issuer: &Pubkey, tender_id: u64) -> Pubkey {
    Pubkey::find_program_address(
        &[TENDER_SEED, issuer.as_ref(), &tender_id.to_le_bytes()],
        &bidseal::id(),
    )
    .0
}

pub fn bid_pda(tender: &Pubkey, bidder: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[BID_SEED, tender.as_ref(), bidder.as_ref()], &bidseal::id()).0
}

pub fn bond_box_pda(tender: &Pubkey, bidder: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[BOND_BOX_SEED, tender.as_ref(), bidder.as_ref()],
        &bidseal::id(),
    )
    .0
}

pub fn send(svm: &mut LiteSVM, ixs: &[Instruction], payer: &Keypair, signers: &[&Keypair]) -> TxResult {
    let blockhash = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(ixs, Some(&payer.pubkey()), &blockhash);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    let res = svm.send_transaction(tx);
    svm.expire_blockhash();
    res
}

pub fn assert_ok(res: TxResult) -> TransactionMetadata {
    match res {
        Ok(m) => m,
        Err(e) => panic!("expected ok, got {:?}\nlogs:\n{}", e.err, e.meta.logs.join("\n")),
    }
}

/// Asserts the transaction failed with the given custom error code (BidSeal or Anchor framework).
pub fn assert_code(res: TxResult, expected_code: u32, label: &str) {
    let err = res.expect_err(&format!("expected error {label} ({expected_code}), got ok"));
    match err.err {
        TransactionError::InstructionError(_, InstructionError::Custom(code)) => {
            assert_eq!(
                code,
                expected_code,
                "wrong error code (got {code}, expected {expected_code} {label})\nlogs:\n{}",
                err.meta.logs.join("\n")
            );
        }
        other => panic!(
            "expected Custom({expected_code} {label}), got {other:?}\nlogs:\n{}",
            err.meta.logs.join("\n")
        ),
    }
}

pub fn assert_err(res: TxResult, expected: BidSealError) {
    let label = format!("{expected:?}");
    assert_code(res, u32::from(expected), &label);
}

pub fn assert_anchor_err(res: TxResult, expected: anchor_lang::error::ErrorCode) {
    let label = format!("{expected:?}");
    assert_code(res, u32::from(expected), &label);
}

pub fn sample_args(auditor: Pubkey, tender_id: u64, mode: BidMode) -> CreateTenderArgs {
    CreateTenderArgs {
        tender_id,
        auditor,
        relayer: Pubkey::default(),
        title: "Enterprise AI Cluster GPU Procurement".to_string(),
        currency: "USD".to_string(),
        requirements_hash: [0xAB; 32],
        mode,
        min_amount: 100_000,
        max_amount: 5_000_000,
        min_technical_score: 0,
        commit_deadline: START_TS + 3_600,
        reveal_start: START_TS + 7_200, // 1-hour blind Envelope 1 technical review gap
        reveal_deadline: START_TS + 10_800,
    }
}
