#!/usr/bin/env python3
"""Minimal external scripting bridge for DaVinci Resolve Studio (MIT-compatible)."""

import json
import os
import sys


def load_resolve():
    script_api = os.environ.get("RESOLVE_SCRIPT_API")
    if not script_api:
        if sys.platform == "win32":
            script_api = os.path.join(
                os.environ.get("PROGRAMDATA", r"C:\ProgramData"),
                "Blackmagic Design",
                "DaVinci Resolve",
                "Support",
                "Developer",
                "Scripting",
            )
        else:
            script_api = "/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting"
    modules_dir = os.path.join(script_api, "Modules")
    if modules_dir not in sys.path:
        sys.path.append(modules_dir)

    import DaVinciResolveScript as dvr  # type: ignore

    resolve = dvr.scriptapp("Resolve")
    if resolve is None:
        raise RuntimeError(
            "Unable to attach to DaVinci Resolve Studio. Ensure Resolve Studio is running and "
            "Preferences > System > General > External scripting using is set to Local."
        )
    return resolve


def main():
    raw = sys.stdin.read()
    payload = json.loads(raw or "{}")
    tool = payload.get("tool", "")
    args = payload.get("arguments") or {}

    try:
        resolve = load_resolve()
        pm = resolve.GetProjectManager()
        project = pm.GetCurrentProject() if pm else None
        timeline = project.GetCurrentTimeline() if project else None

        if tool == "verify_premiere_connection" or tool == "get_premiere_state":
            version = resolve.GetVersionString() if hasattr(resolve, "GetVersionString") else "unknown"
            return print(json.dumps({
                "ok": True,
                "verificationStatus": "verified",
                "data": {
                    "editor": "resolve",
                    "version": version,
                    "projectName": project.GetName() if project else None,
                    "activeTimeline": timeline.GetName() if timeline else None,
                },
            }))

        if tool == "get_sequence_structure":
            if not timeline:
                return print(json.dumps({"ok": False, "verificationStatus": "failed", "error": "No active timeline open."}))
            return print(json.dumps({
                "ok": True,
                "verificationStatus": "verified",
                "data": {
                    "name": timeline.GetName(),
                    "videoTrackCount": timeline.GetTrackCount("video"),
                    "audioTrackCount": timeline.GetTrackCount("audio"),
                    "startFrame": timeline.GetStartFrame(),
                    "endFrame": timeline.GetEndFrame(),
                },
            }))

        if tool == "add_markers_batch":
            if not timeline:
                return print(json.dumps({"ok": False, "verificationStatus": "failed", "error": "No active timeline open."}))
            markers = args.get("markers") or []
            added = 0
            for marker in markers:
                frame_id = int(round(float(marker.get("time", 0)) * float(timeline.GetSetting("timelineFrameRate") or 24)))
                color = str(marker.get("color", "Green")).capitalize()
                name = str(marker.get("name", "Marker"))
                comment = str(marker.get("comment", ""))
                duration = max(1, int(marker.get("durationFrames", 1)))
                if timeline.AddMarker(frame_id, color, name, comment, duration):
                    added += 1
            readback = timeline.GetMarkers() or {}
            status = "verified" if len(readback) >= added else "committed_unverified"
            return print(json.dumps({
                "ok": added == len(markers),
                "verificationStatus": status,
                "data": {"added": added, "markersReadBack": len(readback)},
            }))

        if tool == "save_project":
            if not pm or not project:
                return print(json.dumps({"ok": False, "verificationStatus": "failed", "error": "No active project open."}))
            saved = bool(pm.SaveProject())
            return print(json.dumps({
                "ok": saved,
                "verificationStatus": "verified" if saved else "failed",
                "data": {"saved": saved},
            }))

        return print(json.dumps({
            "ok": False,
            "verificationStatus": "blocked",
            "error": f"Tool '{tool}' is not implemented on Resolve Studio external bridge yet.",
        }))
    except Exception as exc:
        print(json.dumps({
            "ok": False,
            "verificationStatus": "failed",
            "error": str(exc),
        }))


if __name__ == "__main__":
    main()
