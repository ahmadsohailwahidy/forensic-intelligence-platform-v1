"""Decode explicitly synthetic files and measure non-identifying image properties."""
from contextlib import contextmanager
from dataclasses import dataclass
from hashlib import sha256
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import BoundedSemaphore
from time import perf_counter
from typing import BinaryIO
import warnings

import cv2
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from .config import ASSETS, MAX_UPLOAD


MAX_PIXELS = 12_000_000
MAX_DURATION = 120
MAX_SAMPLES = 24
FORMATS = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4", ".webm": "video/webm"}
MODEL = ASSETS / "blaze_face_short_range.tflite"
slots = BoundedSemaphore(2)


class MediaError(Exception):
    def __init__(self, message: str, code: int = 422):
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class Media:
    path: Path
    filename: str
    media_type: str
    size: int
    digest: str


def file_digest(path: Path) -> str:
    with path.open("rb") as source:
        hash_value = sha256()
        for block in iter(lambda: source.read(1024 * 1024), b""):
            hash_value.update(block)
        return hash_value.hexdigest()


def identify(path: Path) -> str:
    suffix = path.suffix.lower()
    kind = FORMATS.get(suffix)
    with path.open("rb") as source:
        header = source.read(256)
    valid = {
        "image/jpeg": header.startswith(b"\xff\xd8\xff"),
        "image/png": header.startswith(b"\x89PNG\r\n\x1a\n"),
        "video/mp4": header[4:8] == b"ftyp",
        "video/webm": header.startswith(bytes.fromhex("1a45dfa3")) and b"webm" in header,
    }
    if not kind:
        raise MediaError("Use a JPEG, PNG, MP4, or WebM file.", 415)
    if not valid[kind]:
        raise MediaError("The file content does not match its extension.", 415)
    return kind


@contextmanager
def spool(source: BinaryIO, filename: str, directory: Path):
    filename = "".join(char for char in filename.replace("\\", "/").rsplit("/", 1)[-1] if char.isprintable())
    suffix = Path(filename).suffix.lower()
    if suffix not in FORMATS:
        raise MediaError("Use a JPEG, PNG, MP4, or WebM file.", 415)
    filename = (Path(filename).stem[:135] or "synthetic-sample") + suffix
    directory.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(prefix="analysis-", dir=directory) as temp:
        path = Path(temp) / ("sample" + suffix)
        hash_value = sha256()
        size = 0
        with path.open("wb") as output:
            for block in iter(lambda: source.read(1024 * 1024), b""):
                size += len(block)
                if size > MAX_UPLOAD:
                    raise MediaError("Files must be 32 MiB or smaller.", 413)
                output.write(block)
                hash_value.update(block)
        if not size:
            raise MediaError("The file is empty.")
        yield Media(path, filename, identify(path), size, hash_value.hexdigest())


def dimensions(width: int, height: int):
    if min(width, height) < 32 or width * height > MAX_PIXELS:
        raise MediaError("Use a file at least 32 × 32 pixels and at most 12 megapixels per frame.")


def read_image(path: Path):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(path) as image:
                dimensions(*image.size)
                if getattr(image, "n_frames", 1) != 1:
                    raise MediaError("Use a still image or upload the animation as MP4 or WebM.")
                return np.array(ImageOps.exif_transpose(image).convert("RGB"))
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombWarning, Image.DecompressionBombError) as error:
        raise MediaError("The image is corrupt or could not be decoded.") from error


@contextmanager
def open_video(path: Path):
    capture = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG, [cv2.CAP_PROP_N_THREADS, 2])
    try:
        if not capture.isOpened():
            raise MediaError("The video could not be opened. Try MP4 (H.264) or WebM (VP8/VP9).")
        width, height, count, fps = (
            capture.get(property_id) for property_id in (
                cv2.CAP_PROP_FRAME_WIDTH, cv2.CAP_PROP_FRAME_HEIGHT,
                cv2.CAP_PROP_FRAME_COUNT, cv2.CAP_PROP_FPS,
            )
        )
        if not all(math.isfinite(value) and value > 0 for value in (width, height, count, fps)) or fps > 240:
            raise MediaError("The video needs valid width, height, frame rate, and duration metadata.")
        dimensions(int(width), int(height))
        duration = count / fps
        if duration > MAX_DURATION:
            raise MediaError("Use a video that is two minutes or shorter.")
        yield capture, int(count), fps, duration
    finally:
        capture.release()


def validate_decodable(media: Media):
    if media.media_type.startswith("image/"):
        read_image(media.path)
        return
    with open_video(media.path) as (capture, _, _, _):
        if not capture.grab():
            raise MediaError("The video contains no readable frames.")


def video_samples(path: Path):
    with open_video(path) as (capture, count, fps, duration):
        indices = np.unique(np.linspace(0, count - 1, min(count, MAX_SAMPLES), dtype=int))
        for index in indices:
            capture.set(cv2.CAP_PROP_POS_FRAMES, int(index))
            ok, frame = capture.read()
            if not ok:
                raise MediaError(f"The video could not be decoded at {index / fps:.2f} s.")
            dimensions(frame.shape[1], frame.shape[0])
            yield cv2.cvtColor(frame, cv2.COLOR_BGR2RGB), round(index / fps, 3), duration, fps


def quality(rgb: np.ndarray):
    grey = cv2.cvtColor(cv2.resize(rgb, (160, 120), interpolation=cv2.INTER_LINEAR), cv2.COLOR_RGB2GRAY)
    laplacian = cv2.Laplacian(grey, cv2.CV_64F)[1:-1, 1:-1]
    return round(float(grey.mean()), 2), round(float(laplacian.var()), 2)


def analyze(media: Media):
    if not slots.acquire(blocking=False):
        raise MediaError("The analysis workers are busy. Try again shortly.", 503)
    try:
        return measure(media)
    finally:
        slots.release()


def measure(media: Media):
    import mediapipe as mp

    started = perf_counter()
    options = mp.tasks.vision.FaceDetectorOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL)),
        running_mode=mp.tasks.vision.RunningMode.IMAGE,
        min_detection_confidence=0.5,
    )
    image = media.media_type.startswith("image/")
    samples = [(read_image(media.path), 0.0, None, None)] if image else video_samples(media.path)
    frames = []
    with mp.tasks.vision.FaceDetector.create_from_options(options) as detector:
        for rgb, timestamp, duration, fps in samples:
            height, width = rgb.shape[:2]
            reduction = min(1.0, 720 / max(width, height))
            small = cv2.resize(rgb, (max(1, round(width * reduction)), max(1, round(height * reduction)))) if reduction < 1 else rgb
            inference_start = perf_counter()
            found = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=small)).detections
            inference_ms = round((perf_counter() - inference_start) * 1000, 2)
            brightness, sharpness = quality(rgb)
            frames.append({
                "time_s": timestamp, "faces": len(found), "brightness": brightness,
                "sharpness": sharpness, "inference_ms": inference_ms,
            })
    if not frames:
        raise MediaError("The media contains no readable frames.")

    def mean(key: str) -> float:
        return round(sum(frame[key] for frame in frames) / len(frames), 2)

    return {
        "media_type": media.media_type, "sha256": media.digest, "width": width, "height": height,
        "duration_s": round(duration, 3) if duration else None, "source_fps": round(fps, 3) if fps else None,
        "samples": len(frames), "detection_frames": sum(frame["faces"] > 0 for frame in frames),
        "max_faces": max(frame["faces"] for frame in frames),
        "brightness": mean("brightness"), "sharpness": mean("sharpness"),
        "inference_ms": mean("inference_ms"),
        "processing_ms": round((perf_counter() - started) * 1000, 2),
        "frames": frames, "detector": "MediaPipe BlazeFace short-range v1",
    }
