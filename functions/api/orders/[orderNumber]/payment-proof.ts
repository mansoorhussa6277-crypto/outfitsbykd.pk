import { errorJson, json, withErrorHandling } from '../../../_lib/http';
import { getSupabaseAdmin, isSupabaseConfigured, mustExec, mustMaybe, PROOFS_BUCKET, uploadBytesToStorage } from '../../../_lib/supabase';
import type { PagesContext } from '../../../_lib/types';

const MAX_PROOF_BYTES = 5 * 1024 * 1024;

export const onRequestPost = withErrorHandling(async (ctx: PagesContext<{ orderNumber: string }>) => {
  const orderNumber = String(ctx.params.orderNumber || '').trim();
  if (!orderNumber) return errorJson('Order number is required.', 400, ctx.request);
  if (!isSupabaseConfigured(ctx.env)) return errorJson('Storage is not configured.', 503, ctx.request);

  const db = getSupabaseAdmin(ctx.env);
  const order = await mustMaybe<any>(db.from('orders').select('id, order_number').ilike('order_number', orderNumber).maybeSingle());
  if (!order) return errorJson('Order not found.', 404, ctx.request);

  const formData = await ctx.request.formData();
  const file = formData.get('proof') || formData.get('file');
  if (!(file instanceof File)) return errorJson('Payment proof file is required.', 400, ctx.request);
  if (file.size > MAX_PROOF_BYTES) return errorJson('File exceeds 5MB limit.', 400, ctx.request);

  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  const contentType = file.type || 'image/jpeg';
  if (!allowed.includes(contentType)) return errorJson('Only JPG, PNG, WebP, or PDF files are allowed.', 400, ctx.request);

  const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : contentType === 'application/pdf' ? 'pdf' : 'jpg';
  const fileName = `${order.order_number.replace(/[^a-zA-Z0-9-]/g, '_')}-${Date.now()}.${ext}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const storedPath = await uploadBytesToStorage(ctx.env, PROOFS_BUCKET, fileName, bytes, contentType, true);

  await mustExec(
    db
      .from('orders')
      .update({
        payment_proof_url: storedPath,
        payment_reference: String(formData.get('reference') || '').trim(),
        payment_status: 'awaiting_verification',
      })
      .eq('id', order.id)
  );

  return json({ ok: true, payment_proof_url: storedPath }, 200, {}, ctx.request);
});
