"""Construire l'application universelle BatiCraft, vérifier son lancement puis créer le DMG."""

import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "target"
SOURCE = ROOT / "desktop" / "macos"


def run(*args, **kwargs):
    subprocess.run(args, cwd=ROOT, check=True, **kwargs)


def main():
    if sys.platform != "darwin":
        raise SystemExit("La création du DMG nécessite macOS et les outils de développement Apple.")
    OUT.mkdir(exist_ok=True)
    run(sys.executable, ROOT / "scripts" / "build_ui.py")
    with tempfile.TemporaryDirectory(prefix="mac-", dir=OUT) as tmp:
        work = Path(tmp)
        stage = work / "image"
        app = stage / "BatiCraft.app"
        contents = app / "Contents"
        resources = contents / "Resources"
        binaries = contents / "MacOS"
        for folder in [resources, binaries]:
            folder.mkdir(parents=True)
        shutil.copyfile(OUT / "BatiCraft.html", resources / "BatiCraft.html")
        shutil.copyfile(ROOT / "LICENSE", resources / "LICENSE")
        info = {
            "CFBundleExecutable": "BatiCraft", "CFBundleName": "BatiCraft",
            "CFBundleDisplayName": "BatiCraft", "CFBundlePackageType": "APPL",
            "CFBundleIdentifier": "io.github.wladilaw.baticraft",
            "CFBundleIconFile": "BatiCraft.icns", "CFBundleDevelopmentRegion": "fr",
            "CFBundleShortVersionString": "0.1.0", "CFBundleVersion": "1",
            "CFBundleInfoDictionaryVersion": "6.0", "LSMinimumSystemVersion": "13.0",
            "NSHighResolutionCapable": True, "NSSupportsAutomaticGraphicsSwitching": True,
        }
        plist = contents / "Info.plist"
        plist.write_bytes(plistlib.dumps(info))
        run("plutil", "-lint", plist)
        run("xcrun", "swiftc", "-swift-version", "5", SOURCE / "icon.swift", "-o", work / "icon")
        icons = work / "BatiCraft.iconset"
        icons.mkdir()
        run(work / "icon", icons)
        run("iconutil", "-c", "icns", icons, "-o", resources / "BatiCraft.icns")
        archs = ["arm64", "x86_64"]
        for arch in archs:
            run("xcrun", "swiftc", "-swift-version", "5", "-O", "-parse-as-library",
                "-target", arch + "-apple-macosx13.0",
                "-framework", "AppKit", "-framework", "WebKit", "-framework", "UniformTypeIdentifiers",
                SOURCE / "main.swift", "-o", work / arch)
        exe = binaries / "BatiCraft"
        run("xcrun", "lipo", "-create", *(work / arch for arch in archs), "-output", exe)
        actual = subprocess.check_output(["xcrun", "lipo", "-archs", exe], text=True).split()
        if set(actual) != set(archs):
            raise RuntimeError(f"Architectures du binaire inattendues {actual}")
        print("Architectures vérifiées", *actual, flush=True)
        run("codesign", "--force", "--sign", "-", "--timestamp=none", app)
        run("codesign", "--verify", "--strict", "--verbose=2", app)
        # WebKit démarre sans ouvrir le dossier persistant de l'utilisateur.
        run(exe, "--smoke-test", timeout=70)
        (stage / "Applications").symlink_to("/Applications", target_is_directory=True)
        image = work / "BatiCraft.dmg"
        run("hdiutil", "create", "-volname", "BatiCraft", "-fs", "HFS+", "-format", "UDZO",
            "-srcfolder", stage, image)
        run("hdiutil", "verify", image)
        os.replace(image, OUT / "BatiCraft.dmg")
    print("Application universelle de test prête dans target/BatiCraft.dmg")


if __name__ == "__main__":
    main()
