export const AUDIO_ROOT = "greyhawk-attack-sounds-audio";

const basename = path => decodeURIComponent(path.split("/").at(-1));
export const expectedNames = catalog => new Set(Object.values(catalog).flatMap(pool => pool.files.map(basename)));
const picker = () => foundry.applications.apps.FilePicker.implementation;

export async function inspectPack(catalog) {
  if (!game.user.isGM) throw new Error("Only a GM can inspect the private sound pack.");
  const expected = expectedNames(catalog);
  const parent = await picker().browse("data", "");
  const exists = parent.dirs?.some(path => path.replace(/\/$/, "") === AUDIO_ROOT);
  const listing = exists ? await picker().browse("data", AUDIO_ROOT) : {files:[]};
  const present = new Set((listing.files ?? []).map(basename));
  const missing = [...expected].filter(name => !present.has(name));
  return {total:expected.size, installed:expected.size-missing.length, missing, exists};
}

export async function uploadPack(files, catalog, onProgress = () => {}) {
  if (!game.user.isGM) throw new Error("Only a GM can upload the private sound pack.");
  const expected = expectedNames(catalog);
  const selected = [...files];
  if (!selected.length) throw new Error("Select the extracted OGG files from the private pack.");
  if (selected.some(file => !expected.has(file.name) || !file.name.endsWith(".ogg") || file.size > 25*1024*1024)) {
    throw new Error("Select only the original OGG files from the private pack (up to 25 MB per file).");
  }
  if (new Set(selected.map(file=>file.name)).size !== selected.length) throw new Error("The selection contains duplicate file names.");
  const before = await inspectPack(catalog);
  if (!before.exists) await picker().createDirectory("data", AUDIO_ROOT);
  const missing = new Set(before.missing);
  let uploaded = 0, skipped = 0;
  for (const [index,file] of selected.entries()) {
    if (!missing.has(file.name)) skipped++;
    else {
      const result = await picker().upload("data", AUDIO_ROOT, file, {}, {notify:false});
      if (!result?.path || result.error) throw new Error(`Upload failed for ${file.name}. Retry to resume; existing files are skipped.`);
      uploaded++;
    }
    onProgress({done:index+1,total:selected.length,uploaded,skipped});
  }
  return {...await inspectPack(catalog),uploaded,skipped};
}
