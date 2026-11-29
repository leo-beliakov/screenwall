import type { Block, Column } from "./blocks.ts";
import type { GreyImage } from "./draw.ts";
import type { TextStyle } from "./font.ts";
import {
  BLACK,
  DARK_GREY,
  LIGHT_GREY,
  MID_GREY,
  PALE_GREY,
  createWhiteImage,
  fillCircle,
  fillRect,
  fillRoundedRect,
  strokeRoundedRect,
} from "./draw.ts";
import { drawCentredText, drawText, findTextTopCentredOn, measureTextHeight } from "./font.ts";

/** What a screen shows under its title: blocks from the top down, and optionally a footer at the bottom. */
export type ScreenContent = { content: Block[]; footer?: Block[] };

/** A Mac window's sidebar: its items, one of them selected. */
export type Sidebar = { items: string[]; selectedItem: string };

type ContentArea = { left: number; width: number; top: number; bottom: number };

const TITLE_TEXT: TextStyle = { scale: 8, grey: BLACK };
const TITLE_HEIGHT = measureTextHeight(TITLE_TEXT.scale);
const GAP_UNDER_TITLE = 88;
const BLOCK_GAP = 56;

const PHONE_WIDTH = 1080;
const PHONE_HEIGHT = 2400;
const PHONE_MARGIN = 64;
const PHONE_TITLE_TOP = 176;
const PHONE_BOTTOM_MARGIN = 120;
const STATUS_BAR_HEIGHT = 80;
const STATUS_BAR_TEXT: TextStyle = { scale: 3, grey: DARK_GREY };

const MAC_WIDTH = 2560;
const MAC_HEIGHT = 1600;
const MAC_MARGIN = 120;
const MAC_TITLE_BAR_HEIGHT = 104;
const MAC_TITLE_BAR_TEXT: TextStyle = { scale: 4, grey: DARK_GREY };
const MAC_TRAFFIC_LIGHT_CENTERS_X = [52, 104, 156];
const MAC_SIDEBAR_WIDTH = 560;
const MAC_SIDEBAR_ITEM_HEIGHT = 96;
const MAC_SIDEBAR_TEXT: TextStyle = { scale: 5, grey: BLACK };

const DIALOG_WIDTH = 960;
const DIALOG_HEIGHT = 600;
const DIALOG_MARGIN = 72;

const WIDGET_WIDTH = 960;
const WIDGET_HEIGHT = 600;
const WIDGET_MARGIN = 64;

/** Draws a 1080×2400 phone screen: a status bar, the title in big text, then the content. */
export function drawPhoneScreen(title: string, screen: ScreenContent): GreyImage {
  const image = createWhiteImage(PHONE_WIDTH, PHONE_HEIGHT);
  const area = {
    left: PHONE_MARGIN,
    width: PHONE_WIDTH - 2 * PHONE_MARGIN,
    top: PHONE_TITLE_TOP + TITLE_HEIGHT + GAP_UNDER_TITLE,
    bottom: PHONE_HEIGHT - PHONE_BOTTOM_MARGIN,
  };
  drawStatusBar(image);
  drawText(image, title, area.left, PHONE_TITLE_TOP, TITLE_TEXT);
  drawScreenContent(image, title, screen, area);
  drawGestureBar(image);
  return image;
}

/** Draws a 2560×1600 Mac window: a title bar strip, a sidebar column, then the title and content. */
export function drawMacWindow(title: string, sidebar: Sidebar, screen: ScreenContent): GreyImage {
  const image = createWhiteImage(MAC_WIDTH, MAC_HEIGHT);
  const titleTop = MAC_TITLE_BAR_HEIGHT + MAC_MARGIN;
  const contentLeft = MAC_SIDEBAR_WIDTH + MAC_MARGIN;
  const area = {
    left: contentLeft,
    width: MAC_WIDTH - contentLeft - MAC_MARGIN,
    top: titleTop + TITLE_HEIGHT + GAP_UNDER_TITLE,
    bottom: MAC_HEIGHT - MAC_MARGIN,
  };
  drawMacTitleBar(image, title);
  drawMacSidebar(image, sidebar);
  drawText(image, title, area.left, titleTop, TITLE_TEXT);
  drawScreenContent(image, title, screen, area);
  return image;
}

/** Draws a 960×600 dialog with a black outline, the title, and the content. */
export function drawDialog(title: string, screen: ScreenContent): GreyImage {
  const image = createWhiteImage(DIALOG_WIDTH, DIALOG_HEIGHT);
  const outline = { x: 0, y: 0, width: DIALOG_WIDTH, height: DIALOG_HEIGHT };
  const area = {
    left: DIALOG_MARGIN,
    width: DIALOG_WIDTH - 2 * DIALOG_MARGIN,
    top: DIALOG_MARGIN + TITLE_HEIGHT + BLOCK_GAP,
    bottom: DIALOG_HEIGHT - DIALOG_MARGIN,
  };
  strokeRoundedRect(image, outline, 48, 8, BLACK);
  drawText(image, title, area.left, DIALOG_MARGIN, TITLE_TEXT);
  drawScreenContent(image, title, screen, area);
  return image;
}

/** Draws a 960×600 home screen widget: a pale grey rounded card with the title and content. */
export function drawWidget(title: string, screen: ScreenContent): GreyImage {
  const image = createWhiteImage(WIDGET_WIDTH, WIDGET_HEIGHT);
  const background = { x: 0, y: 0, width: WIDGET_WIDTH, height: WIDGET_HEIGHT };
  const area = {
    left: WIDGET_MARGIN,
    width: WIDGET_WIDTH - 2 * WIDGET_MARGIN,
    top: WIDGET_MARGIN + TITLE_HEIGHT + BLOCK_GAP,
    bottom: WIDGET_HEIGHT - WIDGET_MARGIN,
  };
  fillRoundedRect(image, background, 64, PALE_GREY);
  drawText(image, title, area.left, WIDGET_MARGIN, TITLE_TEXT);
  drawScreenContent(image, title, screen, area);
  return image;
}

function drawScreenContent(image: GreyImage, title: string, screen: ScreenContent, area: ContentArea): void {
  const footer = screen.footer ?? [];
  const column = { left: area.left, width: area.width };
  const contentHeight = measureStackHeight(screen.content);
  const footerHeight = measureStackHeight(footer);
  const isTooTall = contentHeight + BLOCK_GAP + footerHeight > area.bottom - area.top;
  if (isTooTall) throw new Error(`The content of "${title}" doesn't fit on its screen`);
  drawBlocksDownward(image, screen.content, area.top, column);
  drawBlocksDownward(image, footer, area.bottom - footerHeight, column);
}

function drawBlocksDownward(image: GreyImage, blocks: Block[], top: number, column: Column): void {
  let blockTop = top;
  for (const block of blocks) {
    block.draw(image, blockTop, column);
    blockTop += block.height + BLOCK_GAP;
  }
}

function measureStackHeight(blocks: Block[]): number {
  const blocksHeight = blocks.reduce((sum, block) => sum + block.height, 0);
  const gapsHeight = Math.max(0, blocks.length - 1) * BLOCK_GAP;
  return blocksHeight + gapsHeight;
}

function drawStatusBar(image: GreyImage): void {
  const band = { x: 0, y: 0, width: PHONE_WIDTH, height: STATUS_BAR_HEIGHT };
  const middle = STATUS_BAR_HEIGHT / 2;
  const battery = { x: PHONE_WIDTH - PHONE_MARGIN - 48, y: middle - 12, width: 48, height: 24 };
  const timeTop = findTextTopCentredOn(middle, STATUS_BAR_TEXT.scale);
  fillRect(image, band, LIGHT_GREY);
  drawText(image, "9:41", PHONE_MARGIN, timeTop, STATUS_BAR_TEXT);
  fillRoundedRect(image, battery, 6, DARK_GREY);
}

function drawGestureBar(image: GreyImage): void {
  const bar = { x: (PHONE_WIDTH - 280) / 2, y: PHONE_HEIGHT - 52, width: 280, height: 12 };
  fillRoundedRect(image, bar, 6, DARK_GREY);
}

function drawMacTitleBar(image: GreyImage, title: string): void {
  const strip = { x: 0, y: 0, width: MAC_WIDTH, height: MAC_TITLE_BAR_HEIGHT };
  const divider = { x: 0, y: MAC_TITLE_BAR_HEIGHT - 2, width: MAC_WIDTH, height: 2 };
  const middle = MAC_TITLE_BAR_HEIGHT / 2;
  const titleTop = findTextTopCentredOn(middle, MAC_TITLE_BAR_TEXT.scale);
  fillRect(image, strip, PALE_GREY);
  fillRect(image, divider, LIGHT_GREY);
  for (const centerX of MAC_TRAFFIC_LIGHT_CENTERS_X) fillCircle(image, { x: centerX, y: middle }, 16, MID_GREY);
  drawCentredText(image, title, MAC_WIDTH / 2, titleTop, MAC_TITLE_BAR_TEXT);
}

function drawMacSidebar(image: GreyImage, sidebar: Sidebar): void {
  const panel = { x: 0, y: MAC_TITLE_BAR_HEIGHT, width: MAC_SIDEBAR_WIDTH, height: MAC_HEIGHT - MAC_TITLE_BAR_HEIGHT };
  const divider = { ...panel, x: MAC_SIDEBAR_WIDTH - 2, width: 2 };
  fillRect(image, panel, PALE_GREY);
  fillRect(image, divider, LIGHT_GREY);
  sidebar.items.forEach((item, index) => {
    const itemTop = MAC_TITLE_BAR_HEIGHT + 48 + index * MAC_SIDEBAR_ITEM_HEIGHT;
    const itemMiddle = itemTop + MAC_SIDEBAR_ITEM_HEIGHT / 2;
    const highlight = { x: 24, y: itemTop, width: MAC_SIDEBAR_WIDTH - 48, height: MAC_SIDEBAR_ITEM_HEIGHT };
    const icon = { x: 56, y: itemMiddle - 20, width: 40, height: 40 };
    const labelTop = findTextTopCentredOn(itemMiddle, MAC_SIDEBAR_TEXT.scale);
    const isSelected = item === sidebar.selectedItem;
    if (isSelected) fillRoundedRect(image, highlight, 20, LIGHT_GREY);
    fillRoundedRect(image, icon, 10, MID_GREY);
    drawText(image, item, 128, labelTop, MAC_SIDEBAR_TEXT);
  });
}
