#!/bin/sh
set -e

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export HOMEBREW_NO_AUTO_UPDATE=1

install_node_from_tarball() {
  NODE_VER="v22.12.0"
  case "$(uname -m)" in arm64) NODE_ARCH="arm64" ;; *) NODE_ARCH="x64" ;; esac
  NODE_DIR="$HOME/node-$NODE_VER-darwin-$NODE_ARCH"
  if [ ! -x "$NODE_DIR/bin/node" ]; then
    echo "== downloading node $NODE_VER from nodejs.org =="
    curl -fsSL --retry 5 --retry-delay 5 -o /tmp/node.tar.gz "https://nodejs.org/dist/$NODE_VER/node-$NODE_VER-darwin-$NODE_ARCH.tar.gz"
    tar -xzf /tmp/node.tar.gz -C "$HOME"
  fi
  export PATH="$NODE_DIR/bin:$PATH"
}

if ! command -v node >/dev/null 2>&1; then
  echo "== node missing: trying brew =="
  b=0
  until brew install node || command -v node >/dev/null 2>&1; do
    b=$((b+1))
    if [ "$b" -ge 2 ]; then break; fi
    sleep 10
  done
  if ! command -v node >/dev/null 2>&1; then
    install_node_from_tarball
  fi
fi

cd "$CI_PRIMARY_REPOSITORY_PATH"
npm config set fetch-retries 5 >/dev/null 2>&1 || true
npm config set fetch-retry-mintimeout 5000 >/dev/null 2>&1 || true
echo "== node $(node -v) / npm $(npm -v) =="

# npm sometimes fails on a flaky network on the CI machine: retry before giving up
n=0
until npm install --no-audit --no-fund; do
  n=$((n+1))
  if [ "$n" -ge 3 ]; then echo "npm install failed after $n attempts"; exit 1; fi
  echo "npm install failed, retrying ($n/3)..."
  sleep 15
done

echo "== vite build =="
npm run build
echo "== cap sync =="
npx cap sync ios

NEW_BUILD=$((CI_BUILD_NUMBER + 10))
sed -i '' "s/CURRENT_PROJECT_VERSION = [0-9]*;/CURRENT_PROJECT_VERSION = $NEW_BUILD;/g" "$CI_PRIMARY_REPOSITORY_PATH/ios/App/App.xcodeproj/project.pbxproj"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $NEW_BUILD" "$CI_PRIMARY_REPOSITORY_PATH/ios/App/App/Info.plist" 2>/dev/null || true
