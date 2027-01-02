'use client';
import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { EnquiryWorkspace } from '@/components/marketplace/enquiry-workspace';

export default function BuyerMessagesPage(){
  const {user}=useAuth();
  if(!user?.id)return <Loader2 className="mx-auto h-6 w-6 animate-spin" aria-hidden/>;
  return <Suspense fallback={<Loader2 className="mx-auto h-6 w-6 animate-spin" aria-hidden/>}><EnquiryWorkspace key={user.id} role="BUYER" scope={user.id}/></Suspense>;
}
