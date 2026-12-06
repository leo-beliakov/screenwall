import path from "node:path";
import type { GreyImage } from "./draw.ts";
import type { ScreenContent } from "./screens.ts";
import {
  appGrid,
  banner,
  bigSymbol,
  bigText,
  buttonRow,
  caption,
  card,
  codeBoxes,
  filledButton,
  gap,
  listRows,
  outlineButton,
  picturePlaceholder,
  progressBar,
  roundButton,
  stepDots,
  tagRings,
  textBars,
  textLine,
  toggleRows,
  weekSchedule,
} from "./blocks.ts";
import { drawDialog, drawMacWindow, drawPhoneScreen, drawWidget } from "./screens.ts";

/** A picture file in the demo folder, and how to draw it. */
export type DemoPicture = {
  /** Where the file goes inside the screenwall folder; its extension picks the format. */
  path: string;
  /** Draws the picture: one frame, or several for an animated GIF. */
  drawFrames: () => GreyImage[];
};

const ONBOARDING_STEP_COUNT = 4;
const APP_NAMES = ["CHAT", "VIDEO", "NEWS", "SHOP", "GAMES", "MAIL", "MAPS", "MUSIC"];
const BLOCKED_APPS = ["INSTAGRAM", "YOUTUBE", "REDDIT", "NEWS"];
const MAC_SIDEBAR_ITEMS = ["BLOCKED APPS", "SCHEDULES", "BREAKS", "SETTINGS"];

/** Every picture in the demo folder. */
export const DEMO_PICTURES: DemoPicture[] = [
  phone("1_current/overview.png", {
    content: [card("TODAY", "2 SCHEDULES, 1 BREAK LEFT"), listRows(["ONBOARDING", "HOME", "SETTINGS", "ABOUT"])],
  }),

  phone("1_current/1_onboarding/1_welcome.png", {
    content: [picturePlaceholder(720), textBars(3)],
    footer: [stepDots(1, ONBOARDING_STEP_COUNT), filledButton("GET STARTED")],
  }),
  phone("1_current/1_onboarding/2_permissions.png", {
    content: [
      textBars(2),
      toggleRows([
        { label: "USAGE ACCESS", isOn: true },
        { label: "DRAW OVER APPS", isOn: false },
        { label: "NOTIFICATIONS", isOn: false },
      ]),
    ],
    footer: [stepDots(2, ONBOARDING_STEP_COUNT), filledButton("CONTINUE")],
  }),
  phone("1_current/1_onboarding/3_device_owner.png", {
    content: [card("WHY THIS IS NEEDED", "SO THE APP CAN'T BE REMOVED"), textBars(4)],
    footer: [stepDots(3, ONBOARDING_STEP_COUNT), filledButton("MAKE DEVICE OWNER"), outlineButton("SKIP FOR NOW")],
  }),
  phone(
    "1_current/1_onboarding/4_choose_which_apps_and_websites_to_block_during_work_hours.png",
    {
      content: [textBars(1), appGrid(APP_NAMES, ["CHAT", "VIDEO", "NEWS", "GAMES"])],
      footer: [stepDots(4, ONBOARDING_STEP_COUNT), filledButton("BLOCK 4 APPS")],
    },
    { title: "CHOOSE APPS" },
  ),

  phone("1_current/2_home/1_no_schedules.png", {
    content: [picturePlaceholder(640), caption("ADD ONE TO START BLOCKING")],
    footer: [filledButton("ADD SCHEDULE")],
  }),
  phone("1_current/2_home/2_work_blocking.png", {
    content: [card("BLOCKING UNTIL 17:00", "WORK HOURS, MON TO FRI"), listRows(BLOCKED_APPS)],
    footer: [filledButton("TAKE A BREAK")],
  }),
  phone("1_current/2_home/3_on_a_break.png", {
    content: [gap(64), bigText("04:59"), caption("LEFT OF YOUR BREAK"), gap(64), card("BLOCKING AGAIN AT 10:35")],
    footer: [outlineButton("END BREAK NOW")],
  }),
  phone("1_current/2_home/4_wi-fi_off.png", {
    content: [
      banner("WI-FI IS OFF"),
      card("BLOCKING STILL WORKS", "WEBSITES ARE CHECKED LATER"),
      listRows(BLOCKED_APPS.slice(0, 2)),
    ],
    footer: [outlineButton("OPEN WI-FI SETTINGS")],
  }),
  phone("1_current/2_home/5_break_ending_soon.png", {
    content: [banner("BREAK ENDS IN 1 MINUTE"), gap(64), bigText("00:59"), progressBar(0.9)],
    footer: [filledButton("5 MORE MINUTES"), outlineButton("END BREAK NOW")],
  }),
  phone("1_current/2_home/6_blocked_app_opened.png", {
    content: [gap(64), bigSymbol("blocked"), caption("INSTAGRAM IS BLOCKED"), textBars(2)],
    footer: [filledButton("GO BACK"), outlineButton("TAKE A BREAK")],
  }),

  phone("1_current/3_settings/1_no_password.png", {
    content: [
      toggleRows([
        { label: "USE A PASSWORD", isOn: false },
        { label: "LOCK SETTINGS", isOn: false },
      ]),
      card("NO PASSWORD SET", "ANYONE CAN END A BREAK"),
    ],
    footer: [filledButton("SET PASSWORD")],
  }),
  phone("1_current/3_settings/2_password_set.png", {
    content: [
      toggleRows([
        { label: "USE A PASSWORD", isOn: true },
        { label: "LOCK SETTINGS", isOn: true },
      ]),
      listRows(["CHANGE PASSWORD", "REMOVE APP"]),
    ],
    footer: [outlineButton("TURN OFF PASSWORD")],
  }),
  dialog("1_current/3_settings/3_remove_app_dialog.webp", {
    content: [textLine("STOP BLOCKING INSTAGRAM?")],
    footer: [
      buttonRow([
        { label: "CANCEL", isFilled: false },
        { label: "REMOVE", isFilled: true },
      ]),
    ],
  }),
  phone(
    "1_current/3_settings/old/1_password_set.png",
    {
      content: [card("PASSWORD", "SET ON 2 MARCH"), textBars(3)],
      footer: [outlineButton("CHANGE")],
    },
    { title: "OLD 1" },
  ),
  phone(
    "1_current/3_settings/old/2_password_set.png",
    {
      content: [toggleRows([{ label: "PASSWORD", isOn: true }]), textBars(2)],
      footer: [filledButton("CHANGE PASSWORD")],
    },
    { title: "OLD 2" },
  ),
  phone(
    "1_current/3_settings/old/3_password_set.png",
    { content: [banner("PASSWORD IS ON"), listRows(["CHANGE PASSWORD", "FORGOT PASSWORD?"])] },
    { title: "OLD 3" },
  ),

  phone("1_current/10_about/1_about.jpg", {
    content: [
      picturePlaceholder(400),
      caption("VERSION 2.4.1"),
      listRows(["PRIVACY POLICY", "LICENCES", "SEND FEEDBACK"]),
    ],
  }),
  phone("1_current/2-step_check/1_enter_code.PNG", {
    content: [caption("WE SENT A CODE TO YOUR EMAIL"), codeBoxes("12", 6)],
    footer: [filledButton("CHECK CODE")],
  }),

  phone("2_NFC_unlock/1_option_A/1_tap_the_tag.png", {
    content: [gap(96), tagRings(), caption("HOLD THE PHONE TO THE TAG")],
    footer: [outlineButton("TYPE PASSWORD INSTEAD")],
  }),
  phone("2_NFC_unlock/1_option_A/2_unlocked.png", {
    content: [gap(96), bigSymbol("tick"), caption("BREAK STARTED"), gap(32), card("BLOCKING AGAIN AT 10:35")],
    footer: [filledButton("DONE")],
  }),
  animatedPhone("2_NFC_unlock/2_option_B/1_big_button.gif", [
    { content: [gap(160), roundButton("UNLOCK", "normal"), caption("THEN TAP THE TAG")] },
    { content: [gap(160), roundButton("UNLOCK", "pulse"), caption("THEN TAP THE TAG")] },
    { content: [gap(160), roundButton("UNLOCK", "normal"), caption("THEN TAP THE TAG")] },
    { content: [gap(160), roundButton("UNLOCKED", "done"), caption("BREAK STARTED")] },
  ]),

  macWindow("3_mac/1_main_window/1_blocked_apps.png", "BLOCKED APPS", {
    content: [
      card("BLOCKED DURING WORK HOURS"),
      toggleRows([
        { label: "INSTAGRAM", isOn: true },
        { label: "YOUTUBE", isOn: true },
        { label: "REDDIT", isOn: true },
        { label: "NEWS", isOn: false },
      ]),
    ],
    footer: [buttonRow([{ label: "ADD APP", isFilled: true }])],
  }),
  macWindow("3_mac/1_main_window/2_schedule_editor.png", "SCHEDULES", {
    content: [weekSchedule()],
    footer: [
      buttonRow([
        { label: "CANCEL", isFilled: false },
        { label: "SAVE", isFilled: true },
      ]),
    ],
  }),

  phone("5_references/1_app_one/1_setup/1_welcome.png", {
    content: [picturePlaceholder(560), caption("BLOCK WHAT DISTRACTS YOU")],
    footer: [filledButton("START")],
  }),
  phone("5_references/1_app_one/1_setup/2_pick_apps.png", {
    content: [textBars(1), appGrid(APP_NAMES, ["VIDEO", "GAMES"])],
    footer: [filledButton("BLOCK 2 APPS")],
  }),
  phone("5_references/1_app_one/2_blocked/1_wait_a_moment.png", {
    content: [gap(64), bigText("5"), caption("SECONDS BEFORE VIDEO OPENS"), textBars(2)],
    footer: [outlineButton("CLOSE VIDEO")],
  }),
  phone("5_references/2_app_two/1_main/1_home.png", {
    content: [card("FOCUS SESSION", "45 MINUTES"), listRows(["DEEP WORK", "EVENING", "WEEKEND"])],
    footer: [filledButton("START SESSION")],
  }),
  phone("5_references/2_app_two/1_main/2_in_a_session.png", {
    content: [gap(64), bigText("44:59"), caption("LEFT OF YOUR SESSION"), progressBar(0.02)],
    footer: [outlineButton("GIVE UP")],
  }),
  phone("5_references/3_store_pages/1_app_one.png", {
    content: [card("APP ONE", "4.6 STARS, 12K REVIEWS"), picturePlaceholder(480), textBars(3)],
    footer: [filledButton("INSTALL")],
  }),
  phone("5_references/3_store_pages/2_app_two.png", {
    content: [card("APP TWO", "4.8 STARS, 30K REVIEWS"), picturePlaceholder(480), textBars(3)],
    footer: [filledButton("INSTALL")],
  }),

  phone("lock_screen.png", {
    content: [gap(64), bigText("9:41"), caption("MONDAY 30 NOVEMBER"), gap(96), card("WORK BLOCKING", "UNTIL 17:00")],
    footer: [caption("SWIPE UP TO UNLOCK")],
  }),
  widget("widget.png", {
    content: [textLine("BLOCKING UNTIL 17:00"), progressBar(0.6)],
    footer: [filledButton("TAKE A BREAK")],
  }),
  phone(".draft.png", {
    content: [textBars(4), picturePlaceholder(480), textBars(2)],
  }),
];

function phone(picturePath: string, screen: ScreenContent, options: { title?: string } = {}): DemoPicture {
  const title = options.title ?? deriveTitleFromPath(picturePath);
  return { path: picturePath, drawFrames: () => [drawPhoneScreen(title, screen)] };
}

function animatedPhone(picturePath: string, frames: ScreenContent[]): DemoPicture {
  const title = deriveTitleFromPath(picturePath);
  return { path: picturePath, drawFrames: () => frames.map((frame) => drawPhoneScreen(title, frame)) };
}

function macWindow(picturePath: string, selectedSidebarItem: string, screen: ScreenContent): DemoPicture {
  const title = deriveTitleFromPath(picturePath);
  const sidebar = { items: MAC_SIDEBAR_ITEMS, selectedItem: selectedSidebarItem };
  return { path: picturePath, drawFrames: () => [drawMacWindow(title, sidebar, screen)] };
}

function dialog(picturePath: string, screen: ScreenContent): DemoPicture {
  const title = deriveTitleFromPath(picturePath);
  return { path: picturePath, drawFrames: () => [drawDialog(title, screen)] };
}

function widget(picturePath: string, screen: ScreenContent): DemoPicture {
  const title = deriveTitleFromPath(picturePath);
  return { path: picturePath, drawFrames: () => [drawWidget(title, screen)] };
}

// "3_settings/2_password_set.png" shows "PASSWORD SET": the file name without order number, extension or leading dot.
function deriveTitleFromPath(picturePath: string): string {
  const fileName = path.basename(picturePath, path.extname(picturePath));
  const nameWithoutDot = fileName.replace(/^\./, "");
  const nameWithoutOrder = nameWithoutDot.replace(/^\d+_/, "");
  return nameWithoutOrder.replaceAll("_", " ").toUpperCase();
}
