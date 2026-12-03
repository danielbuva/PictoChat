import { createHandheld } from "./Handheld";
import {
  XL_CAMERA_ANGLE, XL_CAMERA_LENS, XL_DIGITIZER_MARGIN, XL_LED, XL_SMALL_RADIUS, XL_POWER_RADIUS, xlPowerPocket,
  xlPadPocket, xlAudioOpening, xlCameraFloor, xlCameraSeat, xlHingeBarrel, xlHingeEnd, xlHingePin, xlHingeSaddle,
  xlMicStamp, xlPadCap, xlPowerPrint, xlDeckGeometry, XL_TOUCH_Y,
} from "./dsiXLDeck";
import {
  XL_INNER_REAR, XL_HINGE_SEAM_X, XL_LCD_DROP, XL_LCD_Z, xlEdgeInsert, xlInsidePlate, xlOuterLid, xlCoverGlass,
} from "./dsiXLLid";
import {
  DsiXLUnderside, XL_BASE_FRONT_RADIUS, XL_PAN_HEIGHT, XL_PAN_REAR_INSET, XL_PAN_REAR_RADIUS, xlLowerWallProfile,
  xlPanColor,
} from "./dsiXLUnderside";
import { dsiXLInnerBottomHeight, dsiXLInnerTopHeight, dsiXLOuterTopHeight } from "./dsiXLSurfaces";
import {
  DsiHingeCamera, DsiIndicatorSymbols, dsiActionPrint, dsiPadPrint, dsiRoundPocket,
} from "./dsiDeck";

export const parts = {
  XL_CAMERA_ANGLE, XL_CAMERA_LENS, XL_DIGITIZER_MARGIN, XL_LED, XL_SMALL_RADIUS, XL_POWER_RADIUS, xlPowerPocket,
  xlPadPocket, xlAudioOpening, xlCameraFloor, xlCameraSeat, xlHingeBarrel, xlHingeEnd, xlHingePin, xlHingeSaddle,
  xlMicStamp, xlPadCap, xlPowerPrint, xlDeckGeometry, XL_TOUCH_Y, XL_INNER_REAR, XL_HINGE_SEAM_X, XL_LCD_DROP,
  XL_LCD_Z, xlEdgeInsert, xlInsidePlate, xlOuterLid, xlCoverGlass, DsiXLUnderside, XL_BASE_FRONT_RADIUS,
  XL_PAN_HEIGHT, XL_PAN_REAR_INSET, XL_PAN_REAR_RADIUS, xlLowerWallProfile, xlPanColor, dsiXLInnerBottomHeight,
  dsiXLInnerTopHeight, dsiXLOuterTopHeight, DsiHingeCamera, DsiIndicatorSymbols, dsiActionPrint, dsiPadPrint,
  dsiRoundPocket,
};

export const { definition, shellPart, deckPart } = createHandheld("dsixl", parts);
