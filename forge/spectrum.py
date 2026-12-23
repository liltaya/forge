"""Vibration spectrum and the frequencies worth looking at"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from forge.run import Array


@dataclass(frozen=True, slots=True)
class Spectrum:
    frequency: Array  # Hz
    amplitude: Array  # RMS per line, same unit as the signal


def amplitude_spectrum(signal: Array, sample_rate: float) -> Spectrum:
    """One-sided spectrum with a Hann window, scaled so a sine reads its RMS value.

    The window spreads a tone over three lines. Dividing by its mean restores the
    height of the centre line; summing power over lines needs the extra factor 1.5.
    """
    if signal.ndim != 1 or len(signal) < 16:
        raise ValueError("signal must have at least 16 samples in one dimension")
    n = len(signal)
    window = 0.5 - 0.5 * np.cos(2 * math.pi * np.arange(n) / n)
    transform = np.fft.rfft((signal - signal.mean()) * window)
    amplitude = np.abs(transform) / window.sum() * math.sqrt(2)
    return Spectrum(np.fft.rfftfreq(n, 1 / sample_rate), amplitude)
