import { supabase } from '../supabaseClient';
import { onboardingStore } from '../onboardingStore';

export async function uploadDocument(accountId, documentType, uri, mimeType) {
  // Convert URI to Blob/ArrayBuffer based on what Supabase JS expects in RN
  const response = await fetch(uri);
  const blob = await response.blob();
  const ext = uri.split('.').pop();
  const path = `${accountId}/${documentType}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from('rider-documents')
    .upload(path, blob, {
      upsert: true,
      contentType: mimeType || 'application/octet-stream',
    });

  if (uploadError) throw uploadError;

  const { error: dbError } = await supabase
    .from('rider_documents')
    .upsert(
      { riders_account_id: accountId, document_type: documentType, storage_path: path },
      { onConflict: 'riders_account_id,document_type' }
    );

  if (dbError) throw dbError;
}

export async function checkAllDocumentsAndAdvance(accountId) {
  const { data, error } = await supabase
    .from('rider_documents')
    .select('document_type')
    .eq('riders_account_id', accountId);

  if (error) throw error;

  const requiredTypes = ['nin_slip', 'proof_of_address'];

  const existingTypes = data.map((d) => d.document_type);
  const allPresent = requiredTypes.every((req) => existingTypes.includes(req));

  if (allPresent) {
    await onboardingStore.advanceStep('documents');
  }

  return { allPresent, existingTypes };
}
