import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parse } from '../lib/validate.js';
import { conflict } from '../lib/errors.js';
import { audit } from '../services/platform.js';
import { requireAuth } from '../middleware/session.js';

const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
] as const;

export const OCCUPATIONS = ['salaried', 'self_employed', 'business_owner', 'student', 'retired', 'other'] as const;

const age = (dob: string) => {
  const d = new Date(`${dob}T00:00:00Z`);
  const now = new Date();
  let a = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) a--;
  return a;
};

const kycSchema = z.object({
  legalName: z.string().trim().min(2, 'Enter your name as on PAN.').max(100).regex(/^[\p{L}][\p{L} .'-]*$/u, 'Use letters only.'),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date of birth.')
    .refine((d) => !Number.isNaN(Date.parse(d)), 'Enter a valid date of birth.')
    .refine((d) => age(d) >= 18, 'You must be at least 18 years old.')
    .refine((d) => age(d) <= 100, 'Enter a valid date of birth.'),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a valid 10-character PAN.'),
  addressLine: z.string().trim().min(5, 'Enter your full address.').max(200),
  city: z.string().trim().min(2, 'Enter your city.').max(60),
  state: z.enum(INDIAN_STATES, 'Select your state.'),
  pincode: z.string().regex(/^[1-9][0-9]{5}$/, 'Enter a valid 6-digit PIN code.'),
  occupation: z.enum(OCCUPATIONS, 'Select your occupation.'),
  monthlyIncome: z.number().int('Enter a whole rupee amount.').min(0).max(100_000_000),
  bankAccountHolder: z.string().trim().min(2, 'Enter the account holder name.').max(100),
  bankAccountNumber: z.string().regex(/^[0-9]{9,18}$/, 'Enter a valid bank account number (9–18 digits).'),
  bankIfsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC.'),
});

export function kycRoutes(ctx: AppContext) {
  const r = Router();
  const { db, cipher } = ctx;
  r.use(requireAuth);

  r.get('/', async (req, res) => {
    const k = await db.one('SELECT * FROM kyc_profiles WHERE user_id = $1', [req.user!.id]);
    if (!k) return res.json({ kyc: null, states: INDIAN_STATES, occupations: OCCUPATIONS });
    res.json({
      states: INDIAN_STATES,
      occupations: OCCUPATIONS,
      kyc: {
        status: k.status,
        legalName: k.legal_name,
        dateOfBirth: k.date_of_birth,
        panMasked: `••••••${k.pan_last4}`,
        addressLine: k.address_line,
        city: k.city,
        state: k.state,
        pincode: k.pincode,
        occupation: k.occupation,
        monthlyIncome: k.monthly_income_paise / 100,
        bankAccountHolder: k.bank_account_holder,
        bankAccountMasked: `•••• ${k.bank_account_last4}`,
        bankIfsc: k.bank_ifsc,
        submittedAt: k.submitted_at,
        reviewedAt: k.reviewed_at,
        rejectionReason: k.rejection_reason,
      },
    });
  });

  r.post('/', async (req, res) => {
    const b = parse(kycSchema, req.body);
    const existing = await db.one('SELECT status FROM kyc_profiles WHERE user_id = $1', [req.user!.id]);
    if (existing?.status === 'verified') throw conflict('Your KYC is already verified. Contact support to change verified details.');
    if (existing?.status === 'pending') throw conflict('Your KYC is already under review.');
    const panTaken = await db.query('SELECT user_id, pan_encrypted FROM kyc_profiles WHERE pan_last4 = $1 AND user_id <> $2', [
      b.pan.slice(-4), req.user!.id,
    ]);
    if (panTaken.some((row) => cipher.decrypt(row.pan_encrypted) === b.pan)) {
      throw conflict('This PAN is already registered with another AuraCash account.', 'pan_taken');
    }
    await db.query(
      `INSERT INTO kyc_profiles (user_id, status, legal_name, date_of_birth, pan_encrypted, pan_last4, address_line, city, state,
                                 pincode, occupation, monthly_income_paise, bank_account_holder, bank_account_encrypted,
                                 bank_account_last4, bank_ifsc, submitted_at)
       VALUES ($1, 'pending', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, now())
       ON CONFLICT (user_id) DO UPDATE SET
         status = 'pending', legal_name = EXCLUDED.legal_name, date_of_birth = EXCLUDED.date_of_birth,
         pan_encrypted = EXCLUDED.pan_encrypted, pan_last4 = EXCLUDED.pan_last4, address_line = EXCLUDED.address_line,
         city = EXCLUDED.city, state = EXCLUDED.state, pincode = EXCLUDED.pincode, occupation = EXCLUDED.occupation,
         monthly_income_paise = EXCLUDED.monthly_income_paise, bank_account_holder = EXCLUDED.bank_account_holder,
         bank_account_encrypted = EXCLUDED.bank_account_encrypted, bank_account_last4 = EXCLUDED.bank_account_last4,
         bank_ifsc = EXCLUDED.bank_ifsc, submitted_at = now(), reviewed_at = NULL, reviewed_by = NULL, rejection_reason = NULL`,
      [
        req.user!.id, b.legalName, b.dateOfBirth, cipher.encrypt(b.pan), b.pan.slice(-4), b.addressLine, b.city, b.state,
        b.pincode, b.occupation, b.monthlyIncome * 100, b.bankAccountHolder, cipher.encrypt(b.bankAccountNumber),
        b.bankAccountNumber.slice(-4), b.bankIfsc,
      ],
    );
    await audit(ctx, { actorId: req.user!.id, action: 'kyc.submitted', entity: 'user', entityId: req.user!.id, ip: req.ip });
    res.status(201).json({ ok: true });
  });

  return r;
}
