const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function apiUrl(path) {
  return `${API_BASE}${path}`;
}

export async function getApiHealth() {
  try {
    const res = await fetch(apiUrl('/api/health'));
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function runBackendJob({ file, tool, options = {}, onStage }) {
  onStage?.('Creating secure upload session...');

  const createRes = await fetch(apiUrl('/api/uploads/create'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      contentType: file.type || 'application/octet-stream',
      size: file.size,
      tool,
    }),
  });

  if (!createRes.ok) {
    const err = await createRes.json().catch(() => ({}));
    throw new Error(err.error || 'Could not initialize file upload.');
  }

  const { uploadId, uploadToken, uploadUrl, presigned } = await createRes.json();

  onStage?.('Uploading file to isolated temporary storage...');
  const targetUrl = presigned ? uploadUrl : apiUrl(uploadUrl);
  const putHeaders = {
    'Content-Type': file.type || 'application/octet-stream',
  };
  if (!presigned) {
    putHeaders['x-upload-token'] = uploadToken;
  }

  const putRes = await fetch(targetUrl, {
    method: 'PUT',
    headers: putHeaders,
    body: file,
  });

  if (!putRes.ok) {
    const err = await putRes.json().catch(() => ({}));
    throw new Error(err.error || 'File upload failed.');
  }

  onStage?.('Queuing processing job...');
  const jobRes = await fetch(apiUrl('/api/jobs'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      uploadId,
      uploadToken,
      tool,
      options,
    }),
  });

  if (!jobRes.ok) {
    const err = await jobRes.json().catch(() => ({}));
    throw new Error(err.error || 'Could not start processing job.');
  }

  const created = await jobRes.json();
  const jobId = created.id;
  const token = created.downloadToken;

  // Poll job status until completed or failed
  let finalJob = created;
  const deadline = Date.now() + 180_000;

  while (Date.now() < deadline) {
    const statusRes = await fetch(apiUrl(`/api/jobs/${jobId}`), {
      headers: { 'x-job-token': token },
    });
    if (!statusRes.ok) {
      const err = await statusRes.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to check job status.');
    }
    finalJob = await statusRes.json();

    if (finalJob.status === 'queued') {
      onStage?.('Queued in background worker...');
    } else if (finalJob.status === 'processing') {
      onStage?.('Processing document on server...');
    } else if (finalJob.status === 'completed') {
      break;
    } else if (finalJob.status === 'failed') {
      throw new Error(finalJob.error || 'Document processing failed.');
    }

    await new Promise((r) => setTimeout(r, 700));
  }

  if (finalJob.status !== 'completed') {
    throw new Error('Processing timed out. Please try a smaller file.');
  }

  onStage?.('Fetching processed file...');
  const dlPath = `/api/jobs/${jobId}/download?token=${encodeURIComponent(token)}`;
  const dlRes = await fetch(apiUrl(`${dlPath}&direct=1`));
  if (!dlRes.ok) {
    const err = await dlRes.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to download result.');
  }

  const blob = await dlRes.blob();
  return {
    blob,
    jobId,
    downloadToken: token,
    outputFilename: finalJob.outputFilename || 'output.pdf',
    originalSize: finalJob.originalSize,
    resultSize: finalJob.resultSize || blob.size,
    durationMs: finalJob.durationMs,
    meta: finalJob.meta || {},
    deleteJob: async () => {
      await fetch(apiUrl(`/api/jobs/${jobId}`), {
        method: 'DELETE',
        headers: { 'x-job-token': token },
      }).catch(() => {});
    },
  };
}
