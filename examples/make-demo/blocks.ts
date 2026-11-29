import type { GreyImage, Point, Rect } from "./draw.ts";
import type { TextStyle } from "./font.ts";
import {
  BLACK,
  DARK_GREY,
  LIGHT_GREY,
  MID_GREY,
  WHITE,
  drawLine,
  fillCircle,
  fillRect,
  fillRoundedRect,
  strokeCircle,
  strokeRoundedRect,
} from "./draw.ts";
import { drawCentredText, drawText, findTextTopCentredOn, measureTextHeight, measureTextWidth } from "./font.ts";

/** The strip of a screen that blocks are drawn into. */
export type Column = { left: number; width: number };

/** One piece of a screen's content: its height, and how to draw it with its top edge at `top`. */
export type Block = { height: number; draw: (image: GreyImage, top: number, column: Column) => void };

/** A setting shown with an on/off switch. */
export type Toggle = { label: string; isOn: boolean };

/** A button: black with a white label when filled, otherwise a black outline and label. */
export type Button = { label: string; isFilled: boolean };

/** How the big round button looks in one frame of its pulse. */
export type RoundButtonLook = "normal" | "pulse" | "done";

const HEADING_TEXT: TextStyle = { scale: 6, grey: BLACK };
const BODY_TEXT: TextStyle = { scale: 5, grey: BLACK };
const DETAIL_TEXT: TextStyle = { scale: 5, grey: DARK_GREY };
const SMALL_TEXT: TextStyle = { scale: 4, grey: DARK_GREY };
const BANNER_TEXT: TextStyle = { scale: 5, grey: WHITE };
const BIG_TEXT: TextStyle = { scale: 24, grey: BLACK };
const CODE_DIGIT_TEXT: TextStyle = { scale: 12, grey: BLACK };
const BUTTON_TEXT_SCALE = 6;
const ROUND_BUTTON_TEXT_SCALE = 8;

const CARD_PADDING = 48;
const CARD_RADIUS = 32;
const LINE_GAP = 24;
const ROW_HEIGHT = 136;
const DIVIDER_THICKNESS = 2;
const BUTTON_HEIGHT = 160;
const BUTTON_RADIUS = 40;
const BUTTON_PADDING = 72;
const BUTTON_GAP = 32;
const OUTLINE_THICKNESS = 6;

const ROUND_BUTTON_LOOKS: Record<RoundButtonLook, { halo: number; fill: number; outline: number; label: number }> = {
  normal: { halo: WHITE, fill: DARK_GREY, outline: DARK_GREY, label: WHITE },
  pulse: { halo: LIGHT_GREY, fill: BLACK, outline: BLACK, label: WHITE },
  done: { halo: WHITE, fill: WHITE, outline: BLACK, label: BLACK },
};

/** A light grey card with a heading and, optionally, a grey line of detail under it. */
export function card(heading: string, detail?: string): Block {
  const headingHeight = measureTextHeight(HEADING_TEXT.scale);
  const detailHeight = detail ? LINE_GAP + measureTextHeight(DETAIL_TEXT.scale) : 0;
  const height = CARD_PADDING + headingHeight + detailHeight + CARD_PADDING;
  return {
    height,
    draw: (image, top, column) => {
      const textLeft = column.left + CARD_PADDING;
      const headingTop = top + CARD_PADDING;
      fillRoundedRect(image, { x: column.left, y: top, width: column.width, height }, CARD_RADIUS, LIGHT_GREY);
      drawText(image, heading, textLeft, headingTop, HEADING_TEXT);
      if (detail) drawText(image, detail, textLeft, headingTop + headingHeight + LINE_GAP, DETAIL_TEXT);
    },
  };
}

/** Grey bars standing in for a paragraph of text. */
export function textBars(lineCount: number): Block {
  const barHeight = 28;
  const barGap = 24;
  const lineWidths = [1, 0.9, 0.95, 0.85];
  const lastLineWidth = 0.55;
  return {
    height: lineCount * (barHeight + barGap) - barGap,
    draw: (image, top, column) => {
      for (let line = 0; line < lineCount; line++) {
        const isLastLine = line === lineCount - 1;
        const widthFraction = isLastLine ? lastLineWidth : lineWidths[line % lineWidths.length];
        const barTop = top + line * (barHeight + barGap);
        const bar = { x: column.left, y: barTop, width: column.width * widthFraction, height: barHeight };
        fillRoundedRect(image, bar, barHeight / 2, LIGHT_GREY);
      }
    },
  };
}

/** One line of black text from the left edge. */
export function textLine(text: string): Block {
  return {
    height: measureTextHeight(BODY_TEXT.scale),
    draw: (image, top, column) => drawText(image, text, column.left, top, BODY_TEXT),
  };
}

/** One centred line of grey text. */
export function caption(text: string): Block {
  return {
    height: measureTextHeight(DETAIL_TEXT.scale),
    draw: (image, top, column) => drawCentredText(image, text, findCenterX(column), top, DETAIL_TEXT),
  };
}

/** Huge centred text, like a clock or a countdown. */
export function bigText(text: string): Block {
  return {
    height: measureTextHeight(BIG_TEXT.scale),
    draw: (image, top, column) => drawCentredText(image, text, findCenterX(column), top, BIG_TEXT),
  };
}

/** Empty space. */
export function gap(height: number): Block {
  return { height, draw: () => {} };
}

/** List rows, each with a round grey icon and a label, split by thin lines. */
export function listRows(labels: string[]): Block {
  const iconRadius = 40;
  const labelLeftOffset = 2 * iconRadius + 40;
  return {
    height: labels.length * ROW_HEIGHT,
    draw: (image, top, column) => {
      labels.forEach((label, index) => {
        const rowTop = top + index * ROW_HEIGHT;
        const rowMiddle = rowTop + ROW_HEIGHT / 2;
        const iconCenter = { x: column.left + iconRadius, y: rowMiddle };
        const labelTop = findTextTopCentredOn(rowMiddle, BODY_TEXT.scale);
        if (index > 0) drawDivider(image, rowTop, column);
        fillCircle(image, iconCenter, iconRadius, LIGHT_GREY);
        drawText(image, label, column.left + labelLeftOffset, labelTop, BODY_TEXT);
      });
    },
  };
}

/** Rows with a label on the left and an on/off switch on the right. */
export function toggleRows(toggles: Toggle[]): Block {
  return {
    height: toggles.length * ROW_HEIGHT,
    draw: (image, top, column) => {
      toggles.forEach((toggle, index) => {
        const rowTop = top + index * ROW_HEIGHT;
        const rowMiddle = rowTop + ROW_HEIGHT / 2;
        const switchRight = column.left + column.width;
        const labelTop = findTextTopCentredOn(rowMiddle, BODY_TEXT.scale);
        if (index > 0) drawDivider(image, rowTop, column);
        drawText(image, toggle.label, column.left, labelTop, BODY_TEXT);
        drawSwitch(image, { x: switchRight, y: rowMiddle }, toggle.isOn);
      });
    },
  };
}

/** A full-width black button with a white label. */
export function filledButton(label: string): Block {
  return createFullWidthButton({ label, isFilled: true });
}

/** A full-width button with a black outline and label. */
export function outlineButton(label: string): Block {
  return createFullWidthButton({ label, isFilled: false });
}

/** Buttons side by side against the right edge, each as wide as its label. */
export function buttonRow(buttons: Button[]): Block {
  const buttonWidths = buttons.map((button) => measureTextWidth(button.label, BUTTON_TEXT_SCALE) + 2 * BUTTON_PADDING);
  const rowWidth = buttonWidths.reduce((sum, width) => sum + width, 0) + (buttons.length - 1) * BUTTON_GAP;
  return {
    height: BUTTON_HEIGHT,
    draw: (image, top, column) => {
      let left = column.left + column.width - rowWidth;
      buttons.forEach((button, index) => {
        const width = buttonWidths[index];
        drawButton(image, { x: left, y: top, width, height: BUTTON_HEIGHT }, button);
        left += width + BUTTON_GAP;
      });
    },
  };
}

/** A dark grey banner with a white message, for warnings. */
export function banner(message: string): Block {
  const height = 128;
  return {
    height,
    draw: (image, top, column) => {
      const background = { x: column.left, y: top, width: column.width, height };
      const textTop = findTextTopCentredOn(top + height / 2, BANNER_TEXT.scale);
      fillRoundedRect(image, background, CARD_RADIUS, DARK_GREY);
      drawText(image, message, column.left + CARD_PADDING, textTop, BANNER_TEXT);
    },
  };
}

/** A light grey box crossed from corner to corner, standing in for a picture. */
export function picturePlaceholder(height: number): Block {
  const lineThickness = 6;
  const lineInset = lineThickness / 2;
  return {
    height,
    draw: (image, top, column) => {
      const left = column.left + lineInset;
      const right = column.left + column.width - lineInset;
      const bottom = top + height - lineInset;
      fillRect(image, { x: column.left, y: top, width: column.width, height }, LIGHT_GREY);
      drawLine(image, { x: left, y: top + lineInset }, { x: right, y: bottom }, lineThickness, MID_GREY);
      drawLine(image, { x: right, y: top + lineInset }, { x: left, y: bottom }, lineThickness, MID_GREY);
    },
  };
}

/** A grey track filled in black from the left by `fraction`, from 0 to 1. */
export function progressBar(fraction: number): Block {
  const height = 32;
  return {
    height,
    draw: (image, top, column) => {
      const track = { x: column.left, y: top, width: column.width, height };
      const filledPart = { ...track, width: column.width * fraction };
      fillRoundedRect(image, track, height / 2, MID_GREY);
      fillRoundedRect(image, filledPart, height / 2, BLACK);
    },
  };
}

/** Onboarding progress: one dot per step, the current step drawn as a longer black pill. */
export function stepDots(currentStep: number, stepCount: number): Block {
  const dotSize = 24;
  const dotGap = 20;
  const currentDotWidth = 64;
  const rowWidth = (stepCount - 1) * (dotSize + dotGap) + currentDotWidth;
  return {
    height: dotSize,
    draw: (image, top, column) => {
      let left = findCenterX(column) - rowWidth / 2;
      for (let step = 1; step <= stepCount; step++) {
        const isCurrentStep = step === currentStep;
        const width = isCurrentStep ? currentDotWidth : dotSize;
        const dot = { x: left, y: top, width, height: dotSize };
        fillRoundedRect(image, dot, dotSize / 2, isCurrentStep ? BLACK : LIGHT_GREY);
        left += width + dotGap;
      }
    },
  };
}

/** App tiles four to a row, with names under them; selected apps are black with a white tick. */
export function appGrid(appNames: string[], selectedAppNames: string[]): Block {
  const columnCount = 4;
  const tileSize = 176;
  const nameGap = 20;
  const rowGap = 64;
  const rowHeight = tileSize + nameGap + measureTextHeight(SMALL_TEXT.scale);
  const rowCount = Math.ceil(appNames.length / columnCount);
  return {
    height: rowCount * rowHeight + (rowCount - 1) * rowGap,
    draw: (image, top, column) => {
      const cellWidth = column.width / columnCount;
      appNames.forEach((name, index) => {
        const columnIndex = index % columnCount;
        const rowIndex = Math.floor(index / columnCount);
        const tileLeft = column.left + columnIndex * cellWidth + (cellWidth - tileSize) / 2;
        const tileTop = top + rowIndex * (rowHeight + rowGap);
        const tile = { x: tileLeft, y: tileTop, width: tileSize, height: tileSize };
        const tileCenter = { x: tileLeft + tileSize / 2, y: tileTop + tileSize / 2 };
        const isSelected = selectedAppNames.includes(name);
        fillRoundedRect(image, tile, tileSize / 4, isSelected ? BLACK : LIGHT_GREY);
        if (isSelected) drawTick(image, tileCenter, tileSize / 4, WHITE);
        drawCentredText(image, name, tileCenter.x, tile.y + tileSize + nameGap, SMALL_TEXT);
      });
    },
  };
}

/** Boxes for a code: the digits typed so far, then empty boxes, the next one with a thick outline. */
export function codeBoxes(typedDigits: string, boxCount: number): Block {
  const boxWidth = 120;
  const boxHeight = 168;
  return {
    height: boxHeight,
    draw: (image, top, column) => {
      const boxGap = (column.width - boxCount * boxWidth) / (boxCount - 1);
      const digitTop = findTextTopCentredOn(top + boxHeight / 2, CODE_DIGIT_TEXT.scale);
      for (let index = 0; index < boxCount; index++) {
        const box = { x: column.left + index * (boxWidth + boxGap), y: top, width: boxWidth, height: boxHeight };
        const isNextBox = index === typedDigits.length;
        const digit = typedDigits[index];
        strokeRoundedRect(image, box, 16, isNextBox ? 12 : 4, BLACK);
        if (digit) drawCentredText(image, digit, box.x + boxWidth / 2, digitTop, CODE_DIGIT_TEXT);
      }
    },
  };
}

/** An NFC tag inside rings: where to hold the phone. */
export function tagRings(): Block {
  const ringRadii = [320, 240, 160];
  const outerRadius = ringRadii[0];
  const ringThickness = 8;
  const tagSize = 128;
  return {
    height: 2 * outerRadius,
    draw: (image, top, column) => {
      const center = { x: findCenterX(column), y: top + outerRadius };
      const tag = { x: center.x - tagSize / 2, y: center.y - tagSize / 2, width: tagSize, height: tagSize };
      for (const radius of ringRadii) strokeCircle(image, center, radius, ringThickness, MID_GREY);
      fillRoundedRect(image, tag, tagSize / 5, BLACK);
    },
  };
}

/** A big round symbol: a white tick on black, or a black "blocked" sign. */
export function bigSymbol(symbol: "tick" | "blocked"): Block {
  const radius = 180;
  return {
    height: 2 * radius,
    draw: (image, top, column) => {
      const center = { x: findCenterX(column), y: top + radius };
      if (symbol === "tick") drawTickInCircle(image, center, radius);
      else drawBlockedSign(image, center, radius);
    },
  };
}

/** The big round button of the pulse animation: grey, darker inside a halo, or an outline once done. */
export function roundButton(label: string, look: RoundButtonLook): Block {
  const radius = 300;
  const haloWidth = 60;
  const outlineThickness = 16;
  const greys = ROUND_BUTTON_LOOKS[look];
  return {
    height: 2 * (radius + haloWidth),
    draw: (image, top, column) => {
      const center = { x: findCenterX(column), y: top + haloWidth + radius };
      const labelStyle = { scale: ROUND_BUTTON_TEXT_SCALE, grey: greys.label };
      const labelTop = findTextTopCentredOn(center.y, labelStyle.scale);
      fillCircle(image, center, radius + haloWidth, greys.halo);
      fillCircle(image, center, radius, greys.fill);
      strokeCircle(image, center, radius, outlineThickness, greys.outline);
      drawCentredText(image, label, center.x, labelTop, labelStyle);
    },
  };
}

/** Monday to Sunday as columns, with the morning and the afternoon of each work day filled in. */
export function weekSchedule(): Block {
  const days = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
  const workDayCount = 5;
  const dayHeight = 720;
  const labelHeight = measureTextHeight(DETAIL_TEXT.scale);
  return {
    height: labelHeight + LINE_GAP + dayHeight,
    draw: (image, top, column) => {
      const dayWidth = column.width / days.length;
      const daysTop = top + labelHeight + LINE_GAP;
      days.forEach((day, index) => {
        const dayLeft = column.left + index * dayWidth;
        const dayColumn = { x: dayLeft + 12, y: daysTop, width: dayWidth - 24, height: dayHeight };
        const isWorkDay = index < workDayCount;
        drawCentredText(image, day, dayLeft + dayWidth / 2, top, DETAIL_TEXT);
        fillRoundedRect(image, dayColumn, 16, LIGHT_GREY);
        if (isWorkDay) drawWorkHours(image, dayColumn);
      });
    },
  };
}

function createFullWidthButton(button: Button): Block {
  return {
    height: BUTTON_HEIGHT,
    draw: (image, top, column) => {
      const rect = { x: column.left, y: top, width: column.width, height: BUTTON_HEIGHT };
      drawButton(image, rect, button);
    },
  };
}

function drawButton(image: GreyImage, rect: Rect, button: Button): void {
  const labelStyle = { scale: BUTTON_TEXT_SCALE, grey: button.isFilled ? WHITE : BLACK };
  const labelTop = findTextTopCentredOn(rect.y + rect.height / 2, BUTTON_TEXT_SCALE);
  if (button.isFilled) fillRoundedRect(image, rect, BUTTON_RADIUS, BLACK);
  else strokeRoundedRect(image, rect, BUTTON_RADIUS, OUTLINE_THICKNESS, BLACK);
  drawCentredText(image, button.label, rect.x + rect.width / 2, labelTop, labelStyle);
}

// The switch's right edge and vertical middle sit on `rightMiddle`.
function drawSwitch(image: GreyImage, rightMiddle: Point, isOn: boolean): void {
  const width = 136;
  const height = 72;
  const knobRadius = height / 2 - 8;
  const track = { x: rightMiddle.x - width, y: rightMiddle.y - height / 2, width, height };
  const knobCenterX = isOn ? track.x + width - height / 2 : track.x + height / 2;
  fillRoundedRect(image, track, height / 2, isOn ? BLACK : MID_GREY);
  fillCircle(image, { x: knobCenterX, y: rightMiddle.y }, knobRadius, WHITE);
}

function drawTickInCircle(image: GreyImage, center: Point, radius: number): void {
  fillCircle(image, center, radius, BLACK);
  drawTick(image, center, radius / 2, WHITE);
}

function drawBlockedSign(image: GreyImage, center: Point, radius: number): void {
  const lineThickness = 32;
  const slashReach = (radius - lineThickness) / Math.SQRT2; // keeps the square pen's corners inside the ring
  const slashStart = { x: center.x - slashReach, y: center.y - slashReach };
  const slashEnd = { x: center.x + slashReach, y: center.y + slashReach };
  strokeCircle(image, center, radius, lineThickness, BLACK);
  drawLine(image, slashStart, slashEnd, lineThickness, BLACK);
}

function drawTick(image: GreyImage, center: Point, size: number, grey: number): void {
  const thickness = Math.round(size / 3.5);
  const start = { x: center.x - 0.9 * size, y: center.y };
  const corner = { x: center.x - 0.25 * size, y: center.y + 0.65 * size };
  const end = { x: center.x + size, y: center.y - 0.7 * size };
  drawLine(image, start, corner, thickness, grey);
  drawLine(image, corner, end, thickness, grey);
}

function drawWorkHours(image: GreyImage, dayColumn: Rect): void {
  const morning = { ...dayColumn, y: dayColumn.y + 0.2 * dayColumn.height, height: 0.25 * dayColumn.height };
  const afternoon = { ...dayColumn, y: dayColumn.y + 0.5 * dayColumn.height, height: 0.3 * dayColumn.height };
  fillRoundedRect(image, morning, 16, DARK_GREY);
  fillRoundedRect(image, afternoon, 16, DARK_GREY);
}

function drawDivider(image: GreyImage, y: number, column: Column): void {
  const divider = { x: column.left, y: y - DIVIDER_THICKNESS / 2, width: column.width, height: DIVIDER_THICKNESS };
  fillRect(image, divider, LIGHT_GREY);
}

function findCenterX(column: Column): number {
  return column.left + column.width / 2;
}
