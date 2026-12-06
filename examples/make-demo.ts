// Remakes examples/demo/screenwall/ from scratch: placeholder pictures and notes that exercise every folder rule in
// docs/guide.md. Run it from the repo's root with `node examples/make-demo.ts`; the JPEG needs macOS's sips.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { GreyImage } from "./make-demo/draw.ts";
import type { DemoPicture } from "./make-demo/pictures.ts";
import { encodeAnimatedGreyGif } from "./make-demo/gif.ts";
import { DEMO_PICTURES } from "./make-demo/pictures.ts";
import { encodeGreyscalePng } from "./make-demo/png.ts";
import { encodeBlackAndWhiteWebp } from "./make-demo/webp.ts";

const DEMO_FOLDER = path.join(import.meta.dirname, "demo", "screenwall");
const GIF_FRAME_DELAY = 60; // hundredths of a second
const JPEG_QUALITY = 80;

const NOTES: Record<string, string> = {
  "1_current/note.md":
    "The app as it is today. **Home** has every state a schedule can be in; *Settings* shows the password flow.",
  "1_current/2_home/note.md":
    "States in the order a day goes: no schedules yet, blocking during work, a break, then the edge cases.",
  "2_NFC_unlock/note.md": [
    "Unlock a break by tapping the NFC tag instead of typing the password. Two options; **B is my pick**, because the button is easier to hit.",
    "",
    "- A: hold the phone to the tag",
    "- B: one big button, then tap",
  ].join("\n"),
  "2_NFC_unlock/2_option_B/note.md": "The button pulses until the tag is found. See `1_big_button.gif`.",
  "5_references/note.md":
    "Other blocking apps, to compare with. Each app is a sub-page: a folder that holds only folders. *Store pages* is a group of this page's own.",
  "5_references/1_app_one/note.md": "Makes you wait a few seconds before a blocked app opens.",
};

// Text files the viewer must ignore, and empty files that keep an empty folder in git.
const OTHER_FILES: Record<string, string> = {
  "1_current/2_home/notes.txt": "Loose notes about Home. Not a picture or a note.md, so Screenwall ignores it.",
  "1_current/4_widgets/.gitkeep": "",
  "4_ideas/.gitkeep": "",
  "readme.txt": "Placeholder pictures for trying Screenwall. Make them again with `node examples/make-demo.ts`.",
};

recreateEmptyFolder(DEMO_FOLDER);
const tempFolder = fs.mkdtempSync(path.join(os.tmpdir(), "screenwall-demo-"));
try {
  writeTextFiles(NOTES);
  writeTextFiles(OTHER_FILES);
  for (const picture of DEMO_PICTURES) writeDemoPicture(picture, tempFolder);
} finally {
  fs.rmSync(tempFolder, { recursive: true, force: true });
}
printSummary();

function recreateEmptyFolder(folder: string): void {
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
}

function writeTextFiles(files: Record<string, string>): void {
  for (const [relativePath, text] of Object.entries(files)) {
    const isEmptyFile = text === "";
    writeFileInDemoFolder(relativePath, isEmptyFile ? "" : `${text}\n`);
  }
}

function writeDemoPicture(picture: DemoPicture, tempFolder: string): void {
  const frames = picture.drawFrames();
  const extension = path.extname(picture.path).toLowerCase();
  switch (extension) {
    case ".png":
      writeFileInDemoFolder(picture.path, encodeGreyscalePng(takeOnlyFrame(frames)));
      break;
    case ".webp":
      writeFileInDemoFolder(picture.path, encodeBlackAndWhiteWebp(takeOnlyFrame(frames)));
      break;
    case ".gif":
      writeFileInDemoFolder(picture.path, encodeAnimatedGreyGif(frames, GIF_FRAME_DELAY));
      break;
    case ".jpg":
      writeJpegWithSips(picture.path, takeOnlyFrame(frames), tempFolder);
      break;
    default:
      throw new Error(`No encoder for ${picture.path}`);
  }
}

// Draws the picture as a PNG in the temp folder, then has sips turn it into the JPEG.
function writeJpegWithSips(picturePath: string, image: GreyImage, tempFolder: string): void {
  const pngPath = path.join(tempFolder, `${path.parse(picturePath).name}.png`);
  const jpegPath = path.join(DEMO_FOLDER, picturePath);
  const jpegOptions = ["-s", "format", "jpeg", "-s", "formatOptions", String(JPEG_QUALITY)];
  fs.writeFileSync(pngPath, encodeGreyscalePng(image));
  fs.mkdirSync(path.dirname(jpegPath), { recursive: true });
  execFileSync("sips", [...jpegOptions, pngPath, "--out", jpegPath], { stdio: "pipe" });
}

function takeOnlyFrame(frames: GreyImage[]): GreyImage {
  if (frames.length !== 1) throw new Error(`Expected one frame, got ${frames.length}`);
  return frames[0];
}

function writeFileInDemoFolder(relativePath: string, contents: string | Uint8Array): void {
  const filePath = path.join(DEMO_FOLDER, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents);
}

function printSummary(): void {
  const files = fs.readdirSync(DEMO_FOLDER, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  const totalBytes = files.reduce((sum, file) => sum + fs.statSync(path.join(file.parentPath, file.name)).size, 0);
  const shownFolder = path.relative(process.cwd(), DEMO_FOLDER);
  console.log(`Made ${files.length} files in ${shownFolder}: ${Math.round(totalBytes / 1024)} KB`);
}
