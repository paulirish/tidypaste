#!/bin/bash
set -e

TARGET="${1:-tidypaste}"
INSTALL=false
if [ "${2:-}" = "--install" ]; then
  INSTALL=true
elif [ -n "${2:-}" ]; then
  echo "Usage: $0 [tidypaste|unquote] [--install]" >&2
  exit 1
fi

case "$TARGET" in
  tidypaste)
    APP_NAME="TidyPaste"
    BUNDLE_ID="com.paulirish.tidypaste"
    EXEC_NAME="tp"
    ICON_PATH="mac/AppIcon.icns"
    ;;
  unquote)
    APP_NAME="UnquotePaste"
    BUNDLE_ID="com.paulirish.unquotepaste"
    EXEC_NAME="UnquotePaste"
    ICON_PATH="unquotepaste/AppIcon.icns"
    ;;
  *)
    echo "Unknown target: $TARGET (expected tidypaste or unquote)" >&2
    exit 1
    ;;
esac

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST_DIR="$REPO_ROOT/dist"
APP_DIR="$DIST_DIR/${APP_NAME}.app"
CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"

echo "=== Building ${APP_NAME}.app in dist/ ==="

rm -rf "$APP_DIR"
mkdir -p "$MACOS_DIR" "$RESOURCES_DIR"
touch "$DIST_DIR/.metadata_never_index"

cp "$REPO_ROOT/mac/Info.plist" "$CONTENTS_DIR/Info.plist"
APP_VERSION=$(node -p "require('$REPO_ROOT/package.json').version")
/usr/libexec/PlistBuddy -c "Set :CFBundleExecutable $EXEC_NAME" "$CONTENTS_DIR/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $BUNDLE_ID" "$CONTENTS_DIR/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleName $APP_NAME" "$CONTENTS_DIR/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName $APP_NAME" "$CONTENTS_DIR/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $APP_VERSION" "$CONTENTS_DIR/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $APP_VERSION" "$CONTENTS_DIR/Info.plist"
cp "$REPO_ROOT/$ICON_PATH" "$RESOURCES_DIR/AppIcon.icns"

if [ "$TARGET" = "tidypaste" ]; then
  echo "Compiling launcher binary..."
  clang -O3 -Wall -Wextra -Werror -fobjc-arc -mmacosx-version-min=12.0 -arch arm64 -arch x86_64 \
    -framework AppKit "$REPO_ROOT/mac/launcher.m" -o "$MACOS_DIR/$EXEC_NAME"

  echo "Bundling CLI into tidypaste.mjs..."
  "$REPO_ROOT/node_modules/.bin/esbuild" "$REPO_ROOT/bin/tidypaste" \
    --bundle --tree-shaking=true --platform=node --format=esm --target=node24 \
    --external:./pandoc.js --minify --outfile="$RESOURCES_DIR/tidypaste.mjs"
else
  echo "Compiling universal Swift binary..."
  BUILD_TMP=$(mktemp -d)
  trap 'rm -rf "$BUILD_TMP"' EXIT
  swiftc -O -warnings-as-errors -target arm64-apple-macos12.0 \
    -framework AppKit -framework JavaScriptCore \
    "$REPO_ROOT/unquotepaste/main.swift" -o "$BUILD_TMP/${EXEC_NAME}-arm64"
  swiftc -O -warnings-as-errors -target x86_64-apple-macos12.0 \
    -framework AppKit -framework JavaScriptCore \
    "$REPO_ROOT/unquotepaste/main.swift" -o "$BUILD_TMP/${EXEC_NAME}-x86_64"
  lipo -create "$BUILD_TMP/${EXEC_NAME}-arm64" "$BUILD_TMP/${EXEC_NAME}-x86_64" -output "$MACOS_DIR/$EXEC_NAME"

  echo "Bundling unquote.js..."
  "$REPO_ROOT/node_modules/.bin/esbuild" "$REPO_ROOT/unquotepaste/unquote.js" \
    --bundle --tree-shaking=true --format=iife --global-name=UnquotePaste --target=es2020 \
    --minify --outfile="$RESOURCES_DIR/unquote.js"
fi

chmod +x "$MACOS_DIR/$EXEC_NAME"

echo "Signing app bundle (ad-hoc)..."
codesign --force --deep --sign - "$APP_DIR"
echo "=== ${APP_NAME}.app ($APP_VERSION) build completed! ==="

if [ "$INSTALL" = true ]; then
  DEST="/Applications/${APP_NAME}.app"
  BACKUP="/Applications/.${APP_NAME}.app.bak"
  STAGE="/Applications/.${APP_NAME}.app.new"
  rm -rf "$STAGE" "$BACKUP"
  cp -R "$APP_DIR" "$STAGE"
  if [ -e "$DEST" ]; then
    mv "$DEST" "$BACKUP"
  fi
  mv "$STAGE" "$DEST"
  rm -rf "$BACKUP"
  mdimport "$DEST"
  echo "Installed $DEST"
fi
