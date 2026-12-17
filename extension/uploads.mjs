export const pendingUploads = records => records.filter(record => record.status === 'pending' && record.file);

// Explicit callers choose the records. A failed record is retried only by its own button.
export async function uploadQueue(records, { verify, checkCurrent, save, upload, progress, uploaded, settled }) {
  let complete = 0, failed = 0;
  for (const [index, record] of records.entries()) {
    progress(record, index + 1, records.length);
    await verify();
    const uncertain = { ...record, status: 'failed', error: '上一次上传未确认；重试可能产生重复附件。' };
    await save(uncertain);
    checkCurrent();
    let result;
    try { result = await upload(record.file); }
    catch (error) {
      if (error.code === 'auth') throw error;
      const missed = { ...uncertain, error: `${error.message || '上传未确认。'} 若服务器已收到，重试可能产生重复附件。` };
      await save(missed);
      settled?.(missed);
      failed++;
      continue;
    }
    const { file, error, ...metadata } = record;
    const done = { ...metadata, status: 'done' };
    await save(done);
    await verify();
    uploaded(record.id, result.url);
    settled?.(done);
    complete++;
  }
  return { complete, failed };
}
