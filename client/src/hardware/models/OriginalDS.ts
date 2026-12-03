import { createHandheld } from "./Handheld";
import {
  DS_CONTROLS, DS_TOUCH_ACTIVE_AREA, DS_TOUCH_HEIGHT, DS_TOUCH_WIDTH, DS_TOUCH_Y, dsActionCap, dsActionX,
  dsCapLettering, dsDeckGeometry, dsDpadCap, dsHingeSupport, dsPowerCap, dsSmallCap, dsTouchSurround,
} from "./originalDSDeck";
import {
  DS_HINGE_POCKET_WIDTH, DS_LID_BUMPERS, DS_LID_FRONT, DS_LID_REAR, DS_TOP_BEZEL_Y, DS_TOP_LCD_X, DS_TOP_LCD_Y,
  DS_TOP_LCD_Z, DS_TOP_VISIBLE_HEIGHT, DS_TOP_VISIBLE_WIDTH, dsHingeCover, dsHingeReturn, dsHingeKnuckleGeometry,
  dsInnerLidGeometry, dsOuterLidGeometry, dsLidBezelGeometry, dsLidBumperGeometry, dsLidGlassGeometry, dsLidGrain,
} from "./originalDSLid";
import {
  DS_SHOULDER_X, DS_SHOULDER_Z, dsShoulderGeometry, OriginalDSUnderside,
} from "./originalDSUnderside";
import { dsInnerBottomHeight, dsInnerTopHeight, dsOuterTopHeight } from "./originalDSSurfaces";

export const parts = {
  DS_CONTROLS, DS_TOUCH_ACTIVE_AREA, DS_TOUCH_HEIGHT, DS_TOUCH_WIDTH, DS_TOUCH_Y, dsActionCap, dsActionX,
  dsCapLettering, dsDeckGeometry, dsDpadCap, dsHingeSupport, dsPowerCap, dsSmallCap, dsTouchSurround,
  DS_HINGE_POCKET_WIDTH, DS_LID_BUMPERS, DS_LID_FRONT, DS_LID_REAR, DS_TOP_BEZEL_Y, DS_TOP_LCD_X, DS_TOP_LCD_Y,
  DS_TOP_LCD_Z, DS_TOP_VISIBLE_HEIGHT, DS_TOP_VISIBLE_WIDTH, dsHingeCover, dsHingeReturn, dsHingeKnuckleGeometry,
  dsInnerLidGeometry, dsOuterLidGeometry, dsLidBezelGeometry, dsLidBumperGeometry, dsLidGlassGeometry, dsLidGrain,
  DS_SHOULDER_X, DS_SHOULDER_Z, dsShoulderGeometry, OriginalDSUnderside, dsInnerBottomHeight, dsInnerTopHeight,
  dsOuterTopHeight,
};

export const { definition, shellPart, deckPart } = createHandheld("ds", parts);
