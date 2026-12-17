#!/bin/bash
set -e

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST_DIR="$REPO_ROOT/dist"
APP_DIR="$DIST_DIR/UnquotePaste.app"
CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
MARKED_UMD="$REPO_ROOT/node_modules/marked/lib/marked.umd.js"

if [ ! -f "$MARKED_UMD" ]; then
  echo "Error: $MARKED_UMD not found. Run pnpm install first." >&2
  exit 1
fi

echo "=== Building UnquotePaste.app in dist/ ==="

rm -rf "$APP_DIR"
mkdir -p "$MACOS_DIR"
mkdir -p "$RESOURCES_DIR"
touch "$DIST_DIR/.metadata_never_index"

cp "$REPO_ROOT/unquotepaste/Info.plist" "$CONTENTS_DIR/Info.plist"
APP_VERSION=$(node -p "require('$REPO_ROOT/package.json').version")
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $APP_VERSION" "$CONTENTS_DIR/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $APP_VERSION" "$CONTENTS_DIR/Info.plist"
cp "$REPO_ROOT/unquotepaste/AppIcon.icns" "$RESOURCES_DIR/AppIcon.icns"
cp "$MARKED_UMD" "$RESOURCES_DIR/marked.js"

BUILD_TMP=$(mktemp -d)
trap 'rm -rf "$BUILD_TMP"' EXIT

echo "Compiling universal Swift binary..."
swiftc -O -warnings-as-errors -target arm64-apple-macos12.0 \
  -framework AppKit -framework JavaScriptCore \
  "$REPO_ROOT/unquotepaste/main.swift" -o "$BUILD_TMP/UnquotePaste-arm64"
swiftc -O -warnings-as-errors -target x86_64-apple-macos12.0 \
  -framework AppKit -framework JavaScriptCore \
  "$REPO_ROOT/unquotepaste/main.swift" -o "$BUILD_TMP/UnquotePaste-x86_64"
lipo -create "$BUILD_TMP/UnquotePaste-arm64" "$BUILD_TMP/UnquotePaste-x86_64" -output "$MACOS_DIR/UnquotePaste"
chmod +x "$MACOS_DIR/UnquotePaste"

echo "Signing app bundle (ad-hoc)..."
codesign --force --deep --sign - "$APP_DIR"

echo "=== UnquotePaste.app ($APP_VERSION) build completed! ==="
