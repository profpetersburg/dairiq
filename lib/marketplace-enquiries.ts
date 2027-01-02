import { supabase } from '@/lib/supabase';

export type EnquiryRole = 'BUYER' | 'SUPPLIER';
export type Enquiry = {
  id: string;
  buyer_user_id: string;
  supplier_id: string;
  product_id: string | null;
  product_name: string;
  supplier_name: string;
  last_message_at: string;
  last_message_seq: number;
  last_message_preview: string;
  last_sender_role: EnquiryRole | null;
  buyer_read_seq: number;
  supplier_read_seq: number;
  buyer_unread_count: number;
  supplier_unread_count: number;
};
export type EnquiryMessage = {
  id: string;
  enquiry_id: string;
  seq: number;
  sender_role: EnquiryRole;
  body: string;
  created_at: string;
};
export const ENQUIRY_FIELDS = 'id,buyer_user_id,supplier_id,product_id,product_name,supplier_name,last_message_at,last_message_seq,last_message_preview,last_sender_role,buyer_read_seq,supplier_read_seq,buyer_unread_count,supplier_unread_count';
export const ENQUIRY_MESSAGE_FIELDS = 'id,enquiry_id,seq,sender_role,body,created_at';
export function enquiryScope(role: EnquiryRole) { return role === 'BUYER' ? 'buyer_user_id' : 'supplier_id'; }
export function unreadField(role: EnquiryRole) { return role === 'BUYER' ? 'buyer_unread_count' : 'supplier_unread_count'; }
export function unreadFor(enquiry: Enquiry, role: EnquiryRole) { return enquiry[unreadField(role)]; }
export function isEnquiryUuid(value: string | null): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
export function mergeEnquiryMessages(older: EnquiryMessage[], latest: EnquiryMessage[]): EnquiryMessage[] {
  const byId = new Map(older.map(message => [message.id,message]));
  latest.forEach(message => byId.set(message.id,message));
  return Array.from(byId.values()).sort((a,b)=>a.seq-b.seq);
}

export async function getEnquiries(role: EnquiryRole, scope: string, limit: number): Promise<Enquiry[]> {
  const { data,error } = await supabase.from('marketplace_enquiries').select(ENQUIRY_FIELDS)
    .eq(enquiryScope(role),scope).order('last_message_at',{ascending:false}).order('id',{ascending:false}).limit(limit);
  if(error) throw error;
  return (data ?? []) as Enquiry[];
}
export async function getEnquiry(role: EnquiryRole,scope: string,id: string,byProduct=false): Promise<Enquiry|null> {
  if (!isEnquiryUuid(id)) return null;
  const { data,error } = await supabase.from('marketplace_enquiries').select(ENQUIRY_FIELDS)
    .eq(enquiryScope(role),scope).eq(byProduct?'product_id':'id',id).maybeSingle();
  if(error) throw error;
  return data as Enquiry|null;
}
export async function getEnquiryMessages(id: string,before?: number): Promise<EnquiryMessage[]> {
  let query=supabase.from('marketplace_enquiry_messages').select(ENQUIRY_MESSAGE_FIELDS).eq('enquiry_id',id);
  if(before!=null) query=query.lt('seq',before);
  const { data,error }=await query.order('seq',{ascending:false}).limit(50);
  if(error) throw error;
  return ((data??[]) as EnquiryMessage[]).reverse();
}
export async function startEnquiry(productId: string,body: string,clientId: string): Promise<string> {
  const {data,error}=await supabase.rpc('start_marketplace_enquiry',{p_product_id:productId,p_body:body,p_client_message_id:clientId});
  if(error || typeof data!=='string') throw error??new Error('Enquiry creation failed');
  return data;
}
export async function sendEnquiryMessage(id: string,body: string,clientId: string) {
  const {error}=await supabase.rpc('send_marketplace_enquiry_message',{p_enquiry_id:id,p_body:body,p_client_message_id:clientId});
  if(error) throw error;
}
export async function markEnquiryRead(id: string,seen: number) {
  const {error}=await supabase.rpc('mark_marketplace_enquiry_read',{p_enquiry_id:id,p_seen_seq:seen});
  if(error) throw error;
}
