#!/bin/sh
# Install or upgrade Dogear on Apple Silicon. curl downloads have no quarantine flag.
set -eu

repo=https://github.com/cmglezpdev/dogear
# SHA-1 of the Dogear Self-Signed certificate. macOS does not check who signed a curl download, so this script does.
certificate=9808E1FCA807D381B55810735DD006E9058F344E
certificate=${DOGEAR_CERTIFICATE:-$certificate}

fail() {
	echo "install.sh: $1" >&2
	exit 1
}

# Counts the running copies of Dogear, and with "quit" asks each one to quit first.
# Every copy has one bundle ID, wherever it is and whatever its folder is called.
running_copies() {
	osascript -l JavaScript - "$1" <<'JXA'
ObjC.import('AppKit')
function run(argv) {
	const copies = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(
		'io.github.cmglezpdev.dogear',
	)
	// JXA calls a method without arguments when it is read as a property.
	if (argv[0] === 'quit') for (let i = 0; i < copies.count; i++) copies.objectAtIndex(i).terminate
	return copies.count
}
JXA
}

main() {
	[ "$(uname -s)" = Darwin ] || fail "Dogear supports macOS only"
	# A shell under Rosetta reports x86_64, so ask for the hardware architecture.
	[ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] || fail "Dogear requires Apple Silicon"
	command -v curl >/dev/null || fail "curl is not installed"

	tmp=$(mktemp -d)
	stage=
	trap 'rm -rf "$tmp" ${stage:+"$stage"}' EXIT
	trap 'exit 1' HUP INT TERM

	version=${DOGEAR_VERSION:-}
	if [ -z "$version" ]; then
		url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$repo/releases/latest")
		version=${url##*/v}
	fi
	version=${version#v}
	case $version in
	'' | *[!0-9A-Za-z.+-]* | [!0-9]*) fail "could not find a release version at $repo/releases" ;;
	esac

	echo "Downloading Dogear $version"
	curl -fL --progress-bar -o "$tmp/Dogear.zip" "$repo/releases/download/v$version/Dogear-$version-arm64.zip"
	ditto -x -k "$tmp/Dogear.zip" "$tmp/unpacked"

	apps=${DOGEAR_INSTALL_DIR:-/Applications}
	mkdir -p "$apps"
	apps=$(cd "$apps" && pwd -P)
	app=$apps/Dogear.app
	# Stage on the destination volume so replacement uses renames.
	stage=$(mktemp -d "$apps/.dogear.XXXXXX")
	ditto "$tmp/unpacked/Dogear.app" "$stage/Dogear.app"
	case $certificate in
	'' | *[!0-9A-Fa-f]*) fail "DOGEAR_CERTIFICATE is not a certificate hash" ;;
	esac
	codesign --verify --deep --strict \
		-R="identifier \"io.github.cmglezpdev.dogear\" and certificate leaf = H\"$certificate\"" \
		"$stage/Dogear.app" || fail "the download is not a Dogear build signed with the Dogear certificate"

	# Without a count, a copy may still be running, so stop before the app is replaced.
	copies=$(running_copies quit) || fail "could not look for running copies of Dogear"
	attempt=0
	while [ "$copies" -gt 0 ]; do
		[ "$attempt" -lt 30 ] || fail "Dogear did not quit; quit it and run this again"
		sleep 1
		attempt=$((attempt + 1))
		copies=$(running_copies count) || fail "could not look for running copies of Dogear"
	done

	# Keep the previous copy until the replacement succeeds.
	trap '' HUP INT TERM
	if [ -e "$app" ]; then mv "$app" "$stage/old.app"; fi
	if ! mv "$stage/Dogear.app" "$app"; then
		if [ -e "$stage/old.app" ] && ! mv "$stage/old.app" "$app"; then
			backup=$stage/old.app
			stage=
			fail "could not restore $app; the previous copy is at $backup"
		fi
		fail "could not write $app"
	fi
	trap 'exit 1' HUP INT TERM
	echo "Installed $app"
	open "$app"
}

main
