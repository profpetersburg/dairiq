export type RefundCase = {
  id: string; reason_code: string; buyer_description: string; requested_amount: number;
  approved_amount: number | null; currency: string; status: string; supplier_response: string | null;
  supplier_response_due_at: string; created_at: string; resolution_method: string | null;
  wallet_credited_at: string | null; processed_at: string | null;
};

export type RefundChoice = {
  case_id: string; order_id: string; order_number: string; amount: number; currency: string;
  payment_method: string; payment_provider: string | null;
};

const ACTIVE = new Set(['REQUESTED', 'SUPPLIER_RESPONSE_REQUIRED', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING', 'FAILED']);

export function currentRefundCase(cases: RefundCase[], choice?: RefundChoice): RefundCase | undefined {
  return cases.find(c => c.id === choice?.case_id) ?? cases.find(c => ACTIVE.has(c.status)) ?? cases[0];
}

export function refundChoiceKey(choice: RefundChoice) {
  return `${choice.case_id}:${Number(choice.amount).toFixed(2)}:${choice.currency}`;
}

export function refundDestination(choice: RefundChoice) {
  if (choice.payment_method.toUpperCase().includes('MPESA') || choice.payment_method.toUpperCase().includes('M_PESA')) return 'Original M-Pesa account';
  if (choice.payment_method.toUpperCase() === 'CARD') return 'Original payment card';
  return 'Original payment method';
}

export function refundStatus(record: RefundCase) {
  switch (record.status) {
    case 'WALLET_CREDITED': return 'Returned to DairiQ Wallet';
    case 'REFUNDED': return 'Refund confirmed';
    case 'PARTIALLY_REFUNDED': return 'Partial refund confirmed';
    case 'APPROVED': return 'Approved — awaiting return';
    case 'PROCESSING': return 'Return in progress — not yet confirmed';
    case 'FAILED': return 'Return not confirmed — DairiQ reviewing';
    case 'REJECTED': return 'Refund declined';
    case 'SUPPLIER_RESPONSE_REQUIRED': return 'Awaiting supplier response';
    default: return 'Under review';
  }
}
