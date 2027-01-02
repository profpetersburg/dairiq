'use client';
import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useSupplier } from '@/lib/use-supplier';
import { EnquiryWorkspace } from '@/components/marketplace/enquiry-workspace';

export default function SupplierMessagesPage(){
  const {user}=useAuth();const {supplier}=useSupplier();
  if(!user?.id||supplier?.status!=='APPROVED')return <Loader2 className="mx-auto h-6 w-6 animate-spin" aria-hidden/>;
  return <Suspense fallback={<Loader2 className="mx-auto h-6 w-6 animate-spin" aria-hidden/>}><EnquiryWorkspace key={user.id+':'+supplier.id} role="SUPPLIER" scope={supplier.id}/></Suspense>;
}
