import * as tus from "tus-js-client";
import { supabase, supabasePublishableKey, supabaseUrl } from "./supabase";

type UploadOptions = { signal?: AbortSignal; onProgress?: (percent: number) => void };

export async function uploadResumable(file: File, path: string, options: UploadOptions = {}): Promise<void> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) throw new Error("Сессия истекла. Войди в аккаунт ещё раз.");
  if (options.signal?.aborted) throw new DOMException("Upload cancelled", "AbortError");

  const projectId = new URL(supabaseUrl).hostname.split(".")[0];
  const endpoint = "https://" + projectId + ".storage.supabase.co/storage/v1/upload/resumable";

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener("abort", abort);
      callback();
    };
    const upload = new tus.Upload(file, {
      endpoint,
      headers: {
        authorization: "Bearer " + data.session!.access_token,
        apikey: supabasePublishableKey
      },
      metadata: {
        bucketName: "only-us-media",
        objectName: path,
        contentType: file.type,
        cacheControl: "3600"
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      fingerprint: (currentFile, uploadOptions) => Promise.resolve([uploadOptions.endpoint, path, currentFile.name, currentFile.size, currentFile.lastModified].join("|")),
      chunkSize: 6 * 1024 * 1024,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      onError: error => finish(() => reject(error)),
      onProgress: (uploaded, total) => options.onProgress?.(Math.min(100, Math.round(uploaded / total * 100))),
      onSuccess: () => finish(resolve)
    });
    const abort = () => {
      void upload.abort(true).then(() => finish(() => reject(new DOMException("Upload cancelled", "AbortError"))))
        .catch(error => finish(() => reject(error)));
    };
    options.signal?.addEventListener("abort", abort, { once: true });
    void upload.findPreviousUploads().then(previous => {
      if (options.signal?.aborted) { abort(); return; }
      if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
      upload.start();
    }).catch(error => finish(() => reject(error)));
  });
}
