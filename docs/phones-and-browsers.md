# What phones and browsers do to the microphone

Read on 2026-12-24. I did not use a real phone. Everything here is from specifications, browser source code, bug trackers, datasheets and papers. What has to be tried on real devices is listed at the end.

## What the app asks for

```js
getUserMedia({
  audio: {
    echoCancellation: false,
    autoGainControl: false,
    noiseSuppression: false,
    voiceIsolation: false,
    channelCount: 1,
  },
});
```

Then it reads `track.getSettings()` and shows the answer while logging and on every entry: off, ON, or not reported.

The W3C Media Capture and Streams specification (https://www.w3.org/TR/mediacapture-streams/) matters here in three ways. A constraint name the browser does not know is silently ignored. A bare value like `false` is an ideal, not a requirement, so the browser may decline it without an error. And `getSettings()` reports what the browser believes it configured, which the specification allows to differ from measured behaviour. So "off" in the app means "the browser says off".

## iOS Safari, and every browser on iOS

- WebKit supports only `echoCancellation` of the four. `autoGainControl`, `noiseSuppression` and `voiceIsolation` are not in its supported-constraints list, and the request to add them is still open (https://bugs.webkit.org/show_bug.cgi?id=204444). The app therefore shows those as "not reported" on Safari, and says so in the entry.
- `echoCancellation: false` is the useful one: WebKit then captures with the plain RemoteIO audio unit instead of the voice-processing unit (`CoreAudioCaptureUnit.cpp`; https://bugs.webkit.org/show_bug.cgi?id=192932).
- WebKit never selects the audio session's measurement mode, which is what native meter apps use to get an unprocessed signal, and the web Audio Session API (https://www.w3.org/TR/audio-session/) has no way to ask for it. Some input processing may remain that a web page cannot switch off or detect.
- Capturing changes the output: playback volume and routing can jump while the microphone is live (https://bugs.webkit.org/show_bug.cgi?id=218012, 326286, 311451, 281978).
- The sample rate comes from the audio session and varies with the hardware and what else is playing (https://bugs.webkit.org/show_bug.cgi?id=154538).
- An installed web app loses the microphone when it goes to the background or the screen locks (https://bugs.webkit.org/show_bug.cgi?id=239602, 236509, 226620). The app records these interruptions and flags the entry if less than 95 percent of the wall time was captured.
- The screen wake lock works in Safari from 16.4, but in Home Screen apps only from iOS 18.4 (https://bugs.webkit.org/show_bug.cgi?id=254545). On older versions the screen may lock mid-entry.
- `MediaRecorder` gives MP4/AAC.

## Chrome on Android

- All of the constraints are supported and reported.
- With echo cancellation off, Chrome opens the input with the `GENERIC` preset. Its source says this is deliberate and that it does not use `UNPROCESSED` (`media/audio/android/aaudio_stream_wrapper.cc`, https://source.chromium.org/chromium/chromium/src/+/main:media/audio/android/aaudio_stream_wrapper.cc). So what reaches the page is whatever the phone maker's general-purpose recording path does.
- The Android Compatibility Definition (https://source.android.com/docs/compatibility/17/android-17-cdd, section 5.4.2) sets expectations for the voice-recognition path: amplitude flat within ±3 dB from 100 Hz to 4 kHz (a SHOULD), ±20 dB allowed from 30 to 100 Hz, and linear level tracking over a 30 dB range around 90 dB SPL. Section 5.11 describes the unprocessed path. Chrome uses neither, so none of those figures is promised for a web page. I use them only as a sense of scale.
- `MediaRecorder` gives WebM/Opus, and MP4 in recent versions.

## Firefox on Android

Supports the gain-control and noise-suppression constraints (https://bugzilla.mozilla.org/show_bug.cgi?id=1882846). `MediaRecorder` gives Ogg or WebM Opus. Wake lock from Firefox 126.

## The microphone itself

Two datasheets for the kind of MEMS microphone phones use: Infineon IM69D130 (sensitivity ±1 dB, 69 dB(A) signal-to-noise, acoustic overload at 130 dB SPL, low-frequency roll-off at 28 Hz) and Knowles SPH0645LM4H-B (±3 dB, 65 dB(A), 120 dB SPL). The capsule is better than people assume. The unknowns are the port, the case, the gain staging and the software after it.

A signal-to-noise ratio of 65 to 69 dB(A) relative to 94 dB SPL puts the microphone's own noise around 25 to 30 dB(A). A quiet bedroom at night is in that range. So the quiet baseline reads louder than the room and differences come out smaller than they are. The app says this in Setup.

## What studies of phone sound apps found

- Kardous and Shaw, "Evaluation of smartphone sound measurement applications", J. Acoust. Soc. Am. 135(4), EL186 (2014), doi:10.1121/1.4865269. A few iOS apps were within ±2 dB(A) of a reference meter, over 65 to 95 dB only. Android apps were not. Their 2016 follow-up found external calibrated microphones brought apps within ±1 dB (https://pmc.ncbi.nlm.nih.gov/articles/PMC5102154/).
- Murphy and King, "Testing the accuracy of smartphones and sound level meter applications for measuring environmental noise", Applied Acoustics 106 (2016) 16 to 22. A 27 dB(A) background read as 35.4 on iOS and 24.2 on Android on average, with standard deviations of 3.7 to 7.6 dB on iOS and 8 to 9.7 dB on Android.
- The NIOSH Sound Level Meter app (https://www.cdc.gov/niosh/noise/about/app.html) claims ±2 dB(A), is iOS only, and its makers say an Android version is not possible because of the variety of devices.

All of those are native apps. I found no peer-reviewed validation of a sound level meter running in a browser. A browser adds one more layer the app cannot see through.

## What this means for the design

1. Never show an absolute level by default.
2. Compare like with like: same browser, same microphone, same reported processing.
3. Show what the browser reported, every time.
4. Report bass (C minus A, and the octave bands), but tell the user the two lowest bands are indications.
5. Flag clipping and interruptions instead of hiding them.

## To try on real phones before trusting it

See "Not tested on a real phone" in `testing.md`.
