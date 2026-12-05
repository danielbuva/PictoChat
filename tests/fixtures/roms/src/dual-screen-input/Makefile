# SPDX-License-Identifier: Zlib
# Built by ../../build.sh inside the pinned BlocksDS Docker image.
BLOCKSDS	?= /opt/wonderful/thirdparty/blocksds/core
NAME		:= dual-screen-input
GAME_TITLE	:= PCT dual-screen-input
GAME_SUBTITLE	:= PictureChat test fixture
GAME_AUTHOR	:= PictoChat contributors
# A non-"####" game code makes cores treat the card as a retail-style card
# with SPI EEPROM save memory (homebrew cards have no save chip).
NDSTOOL_ARGS	:= -g PCTA 01 PCTDUALSCRN 0
include $(BLOCKSDS)/sys/default_makefiles/rom_arm9/Makefile
