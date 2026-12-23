"""Spectrum scaling, and whether faults show up at the frequencies theory gives"""

from __future__ import annotations

import math

import numpy as np
import pytest

from forge.actions import InjectFault
from forge.run import Run
from forge.spectrum import amplitude_spectrum

RATE = 12800.0


def test_a_sine_reads_its_rms_value() -> None:
    n = 8192
    frequency = 40 * RATE / n  # exactly on a line
    signal = 3.0 * np.sin(2 * math.pi * frequency * np.arange(n) / RATE)
    result = amplitude_spectrum(signal, RATE)
    peak = int(np.argmax(result.amplitude))
    assert result.frequency[peak] == frequency
    assert result.amplitude[peak] == pytest.approx(3.0 / math.sqrt(2), rel=1e-9)


def test_line_powers_add_up_to_the_signal_power() -> None:
    # Parseval, with the noise bandwidth of the Hann window.
    signal = np.random.default_rng(3).normal(size=65536)
    result = amplitude_spectrum(signal, RATE)
    assert np.sum(result.amplitude**2) / 1.5 == pytest.approx(np.var(signal), rel=0.02)


def test_unbalance_appears_at_shaft_speed() -> None:
    run = Run()
    run.apply(InjectFault(kind="rotor_unbalance", target="M-301", ramp=0))
    run.advance(5)
    speed = run.view()["machines"][1]["speed"] / (2 * math.pi)
    wave = 1000 * run.waveform("M-301", sample_rate=RATE, count=16384)
    result = amplitude_spectrum(wave, RATE)
    peak = result.frequency[int(np.argmax(result.amplitude))]
    assert peak == pytest.approx(speed, abs=RATE / 16384)


def test_bearing_impacts_appear_in_the_envelope() -> None:
    # Impacts excite a housing mode, so the raw spectrum shows the mode. Rectifying
    # the signal moves the impact rate down to where it can be read.
    run = Run()
    run.apply(InjectFault(kind="bearing_wear", target="M-401", severity=0.9, ramp=1))
    run.advance(5)
    speed = run.view()["machines"][2]["speed"] / (2 * math.pi)
    expected = 7 / 2 * speed * (1 - 11.5 / 44.4)

    wave = run.waveform("M-401", sample_rate=25600, count=65536)
    raw = amplitude_spectrum(wave, 25600)
    assert 2500 < raw.frequency[int(np.argmax(raw.amplitude))] < 3900

    envelope = amplitude_spectrum(np.abs(wave), 25600)
    band = (envelope.frequency > 80) & (envelope.frequency < 250)
    peak = envelope.frequency[band][int(np.argmax(envelope.amplitude[band]))]
    assert peak == pytest.approx(expected, rel=0.01)
