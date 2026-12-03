import { createHandheld } from "./Handheld";
import {
  DSI_CAMERA, DSI_CAMERA_ANGLE, DSI_TOUCH_OFFSET, DSI_TOUCH_VERTICAL_BORDER, DSI_LED, DSI_MIC_X, dsiLedFlange,
  dsiLensFloor, dsiMicFloor, dsiMicStamp, dsiHingePin, dsiInnerBarrel, dsiDeckGeometry, dsiRoundPocket,
  dsiEndKnuckle, dsiIndicatorKnuckle, DsiHingeCamera, DsiIndicatorSymbols, dsiActionPrint, dsiHingeFoot,
  dsiPadGeometry, dsiPadPocket, dsiPadPrint, dsiPowerPrint, dsiTouchSeat,
} from "./dsiDeck";
import {
  DSI_KNUCKLE_LENGTH, DSI_LCD_BORDER, DSI_LCD_VERTICAL_BORDER, DSI_LCD_Y, DSI_LCD_Z, dsiHingeLand,
  dsiInnerLidGeometry,
} from "./dsiInnerLid";
import {
  DSI_OUTER_COLLAR_X, dsiKnuckleSkirt, dsiLedSurface, dsiOuterCollar, dsiOuterLid, dsiSweepBarrelEnds,
} from "./dsiOuterLid";
import {
  DsiUnderside, DSI_BASE_FRONT_RADIUS, DSI_BASE_REAR_RADIUS, DSI_FLAP_CENTER_Z, DSI_PAN_HEIGHT,
} from "./dsiUnderside";
import { dsiInnerBottomHeight, dsiInnerTopHeight, dsiOuterTopHeight } from "./dsiSurfaces";

export const parts = {
  DSI_CAMERA, DSI_CAMERA_ANGLE, DSI_TOUCH_OFFSET, DSI_TOUCH_VERTICAL_BORDER, DSI_LED, DSI_MIC_X, dsiLedFlange,
  dsiLensFloor, dsiMicFloor, dsiMicStamp, dsiHingePin, dsiInnerBarrel, dsiDeckGeometry, dsiRoundPocket,
  dsiEndKnuckle, dsiIndicatorKnuckle, DsiHingeCamera, DsiIndicatorSymbols, dsiActionPrint, dsiHingeFoot,
  dsiPadGeometry, dsiPadPocket, dsiPadPrint, dsiPowerPrint, dsiTouchSeat, DSI_KNUCKLE_LENGTH, DSI_LCD_BORDER,
  DSI_LCD_VERTICAL_BORDER, DSI_LCD_Y, DSI_LCD_Z, dsiHingeLand, dsiInnerLidGeometry, DSI_OUTER_COLLAR_X,
  dsiKnuckleSkirt, dsiLedSurface, dsiOuterCollar, dsiOuterLid, dsiSweepBarrelEnds, DsiUnderside,
  DSI_BASE_FRONT_RADIUS, DSI_BASE_REAR_RADIUS, DSI_FLAP_CENTER_Z, DSI_PAN_HEIGHT, dsiInnerBottomHeight,
  dsiInnerTopHeight, dsiOuterTopHeight,
};

export const { definition, shellPart, deckPart } = createHandheld("dsi", parts);
