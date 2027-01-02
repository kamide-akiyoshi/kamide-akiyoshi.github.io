/**
 * @typedef {{position: number, key: string}} SongKeyChange
 * @typedef {SongKeyChange[] & {handleBeatPlay: (position: number) => void, handleSeek: (position: number) => void}} SongKeyTimeline
 * @typedef {HTMLDivElement & {setSongKeyTimeline: (songKeyTimeline?: SongKeyTimeline, duration?: number) => void}} SongKeyTimelineElement
 */
const setupSongle = (
  chordView,
  /** @type {(key: string) => void} */ onChangeKey,
  /** @type {(beat: number, numerator: number) => void} */ onChangeBeat,
  /** @type {() => void} */ onReady,
  /** @type {URLSearchParams} */ searchParams
) => {
  const rootElement = document.getElementById("songlePlayer");
  if( !rootElement ) {
    alert("No container element found to embed Songle Widget");
    return;
  }
  const HTTPS_URL_PREFIX = "https://";
  const SONGLE_SONG_URL_PREFIX = `${HTTPS_URL_PREFIX}songle.jp/songs/`;
  const SONGLE_WIDGET_API_URL_PREFIX = `${HTTPS_URL_PREFIX}widget.songle.jp/api/v1/`;

  const urlInput = /** @type {HTMLInputElement | null} */ (document.getElementById("SongleUrl"));
  const songKeyInput = /** @type {HTMLInputElement | null} */ (document.getElementById("SongleKeySig"));  
  const enterButton = /** @type {HTMLButtonElement | null} */ (document.getElementById("EnterSongleUrl"));
  const errorMessageElement = rootElement.querySelector(".error");
  const headerElement = rootElement.querySelector(".header");
  const keyTimelineElement = /** @type {SongKeyTimelineElement | null} */ (rootElement.querySelector(".key_timeline"));
  const volumeElement = document.getElementById("songleVolume");
  const positionElement = document.getElementById("songlePosition");
  const durationElement = document.getElementById("songleDuration");
  const tempoElement = document.getElementById("songleTempo");
  const bpmElement = tempoElement?.querySelector(".bpm");
  const chordElement = document.getElementById("songleChord");
  const autoChordPlayCheckbox = /** @type {HTMLInputElement | null} */ (document.getElementById("autoChordPlay"));
  autoChordPlayCheckbox?.addEventListener("change", () => {
    autoChordPlayCheckbox.checked ? chordView.clear() : chordView.stop();
  });
  const showError = (message = "") => {
    if (errorMessageElement) {
      errorMessageElement.textContent = message;
    } else if ( message ) {
      alert(message);
    }
  };
  /** @param {string} text */
  const toSongKeyTimeline = (text) => {
    if (!text) return;
    let position = 0;
    /** @type {SongKeyTimeline} */
    const timeline = text.split(",").reduce((tl, token, index) => {
      if (index & 1) {
        position = parseInt(token);
      } else {
        tl.push({ position, key: token });
      }
      return tl;
    }, []);
    let nextIndex = 1;
    let nextPosition = timeline[nextIndex]?.position;
    timeline.handleBeatPlay = (newPosition) => {
      if (nextPosition > newPosition) return;
      const t = timeline[nextIndex];
      if (t) onChangeKey?.(t.key);
      nextPosition = timeline[++nextIndex]?.position;
    };
    timeline.handleSeek = (newPosition) => {
      nextIndex = timeline.findIndex((t) => t.position > newPosition);
      if (nextIndex < 0) nextIndex = timeline.length;
      onChangeKey?.(timeline[nextIndex > 0 ? nextIndex - 1 : 0].key);
      nextPosition = timeline[nextIndex]?.position;
    };
    return timeline;
  };
  if( keyTimelineElement ) {
    keyTimelineElement.addEventListener("click", () => {
      songKeyInput.parentNode.classList.toggle("closed");
    });
    keyTimelineElement.setSongKeyTimeline = (songKeyTimeline, duration) => {
      while (keyTimelineElement.firstChild) {
        keyTimelineElement.removeChild(keyTimelineElement.firstChild);
      }
      if (!songKeyTimeline) {
        return;
      }
      // While duretion undetermined, avoid zero duration to calculate the timeline bar width correctly
      const nonZeroDuration = duration ?? songKeyTimeline[songKeyTimeline.length - 1].position + 30000;
      songKeyTimeline.forEach((t, i) => {
        const { position, key } = t;
        const endPosition = songKeyTimeline[i + 1]?.position ?? nonZeroDuration;
        const element = document.createElement("div");
        element.textContent = i ? key : `🔑${key}`;
        element.classList.add("key");
        element.style.width = `${(endPosition - position) / nonZeroDuration * 100}%`;
        keyTimelineElement.appendChild(element);
      });
    }
  }
  const fetchChords = async (/** @type {string} */ songUrl) => {
    const apiUrl = `${SONGLE_WIDGET_API_URL_PREFIX}song/chord.json?url=${songUrl}`;
    try {
      const response = await fetch(apiUrl);
      if (!response.ok) {
        const httpErrorMessage = `${response.status} ${response.statusText}`;
        console.error(`Failed to fetch chords from ${apiUrl}: ${httpErrorMessage}`);
        return;
      }
      const { chords } =
        /**
         * @type {{
         *    chords: {
         *      index: number,
         *      start: number,
         *      duration: number,
         *      name: string
         *    }[]
         * }}
         */
        (await response.json());
      return chords;
    } catch (error) {
      console.error(`Failed to fetch chords from ${apiUrl}:`, error);
      return;
    }
  };
  /** @typedef {{ start: number, duration: number, hour: number, isMinor: boolean }} ClockHour */
  const inferPartialSongKey = (
    /** @type {ClockHour[]} */ clockHours
  ) => {
    const durationMap = /** @type {Map<number, [number, number]>} */ (new Map());
    clockHours.forEach(({ duration, hour, isMinor }) => {
      let pair = durationMap.get(hour);
      pair || durationMap.set(hour, pair = [0, 0]);
      pair[isMinor ? 1 : 0] += duration;
    });
    const peak = durationMap.entries().reduce(
      (
        /** @type { { duration: number, entry?: [number, [number, number]]} } */ peak,
        /** @type { [number, [number, number]] } */ entry
      ) => {
        const [key, pair] = entry;
        const duration = [
          pair, // Tonic
          durationMap.get(key+1), // Dominant
          durationMap.get(key-1), // Sub-dominant
        ].reduce(
          (total, p) => total + (p?.reduce((a, b) => a + b) ?? 0),
          0
        );
        if( duration > peak.duration ) {
          peak.duration = duration;
          peak.entry = entry;
        }
        return peak;
      },
      ({ duration: 0 })
    );
    const [hour, [major, minor]] = peak.entry;
    return /** @type {[number, boolean]} */ ([hour, minor > major]);
  };
  const inferSongKey = (
    /** @type {Awaited<ReturnType<fetchChords>>} */ chords
  ) => {
    const clockHours = /** @type {ClockHour[]} */ ([]);
    chords?.forEach(
      ({ start, duration, name }) => {
        const { hasValue, hour, isMinor } = new Music.Chord(name);
        hasValue && clockHours.push({ start, duration, hour, isMinor });
      },
    );
    if( ! clockHours.length ) return "";
    const songKeyStarts = [0];
    const WINDOW_SIZE = 8;
    let updown = 0;
    let peakDiff = 0;
    let peakStart = 0;
    clockHours.forEach(({ start }, index) => {
      const startIndex = index - WINDOW_SIZE; if( startIndex < 0 ) return;
      const endIndex = index + WINDOW_SIZE; if( endIndex >= clockHours.length ) return;
      const beforeHourSum = clockHours.slice(startIndex, index).reduce((sum, { hour }) => sum + hour, 0);
      const afterHourSum = clockHours.slice(index, endIndex).reduce((sum, { hour }) => sum + hour, 0);
      const diff = Math.abs(afterHourSum - beforeHourSum) / WINDOW_SIZE;
      if( diff > 1.8 && !updown ) {
        updown = 1;
      } else if( diff < 1 && updown ) {
        updown = 0;
      }
      if( updown === 1 ) {
        if( diff > peakDiff ) {
          peakDiff = diff;
          peakStart = start;
        } else {
          songKeyStarts.push(peakStart);
          peakDiff = 0;
          peakStart = 0;
          updown = -1;
        }
      }
    });
    const songKeyTimeline = songKeyStarts.reduce((tl, songKeyStart, index) => {
      const next = songKeyStarts[index + 1] ?? Number.MAX_SAFE_INTEGER;
      const songKey = inferPartialSongKey(clockHours.filter(({ start }) => start >= songKeyStart && start < next));
      const [, lastSongKey] = tl[tl.length - 1] ?? [];
      if( !lastSongKey || lastSongKey[0] !== songKey[0] || lastSongKey[1] !== songKey[1] ) {
        tl.push([songKeyStart, songKey]);
      }
      return tl;
    }, /** @type {[number, [number, boolean]][]} */ ([])).flatMap(
      ([start, [hour, isMinor]]) => [start, Music.majorMinorTextOf(hour, isMinor)]
    );
    songKeyTimeline.shift(); // Remove the first key's start position
    return songKeyTimeline.join(",");
  };
  /** @type {Record<number, string>} */
  const errorMessages = {
    100: "Could not embed: Song already deleted",
    101: "Could not embed: Song not permitted",
    200: "Music map loading aborted",
    201: "Music map loading failed",
    300: "Song file (mp3) download failed",
  };
  /** @param {string} apiKey @param {number} status */
  const showSongleError = (/** @type {string} */ apiKey, /** @type {number} */ status) => {
    const message = `Songle error ${status} : ${errorMessages[status] ?? "Unknown error"}`;
    console.error(`${message} (Widget API key = "${apiKey}")`);
    showError(message);
  };
  let widgetElement, widget;
  volumeElement?.addEventListener("input", () => {
    if (widget) {
      widget.volume = volumeElement.value;
    }
  });
  const close = () => {
    headerElement.classList.add("closed");
    delete window.onSongleWidgetReady;
    delete window.onSongleWidgetError;
    chordView.stop();
    if (widgetElement) {
      widgetElement.remove();
      widgetElement = undefined;
    }
    keyTimelineElement?.setSongKeyTimeline();
    [
      bpmElement,
      positionElement,
      durationElement,
      chordElement,
      errorMessageElement
    ].forEach((element) => element.textContent = "");
    PianoKeyboard.setSongTitleToDocument(undefined);
    urlInput.required = true; // Re-add the previously removed "required" attribute
  };
  let apiKeySequence = 0;
  const newApiKey = () => `clockchord-songle-player-${++apiKeySequence}`;
  const open = async (params) => {
    const {songKeyTimelineText, ...otherParams} = params ?? {};
    if (widget) {
      const { remove } = widget;
      if (remove) {
        remove();
      } else {
        console.warn("Function widget.remove() undefined, so skipped");
      }
      widget = undefined;
      close();
    }
    if( typeof SongleWidgetAPI === "undefined" ) {
      showError("Songle Widget API not available now");
      return;
    }
    showError();
    urlInput.value = params.url;
    songKeyInput.value = songKeyTimelineText;
    keyTimelineElement.style.fontStyle = null;
    if (!params.url) {
      return;
    }
    // Remove "required" attribute to accept the empty URL for removing the widget
    // (urlInput.required="false" does not remove the attribute)
    urlInput.removeAttribute("required");
    //
    if (!songKeyTimelineText && typeof SONG_KEYS !== "undefined") {
      const registeredKeys = SONG_KEYS.get(params.url);
      if (registeredKeys) {
        songKeyInput.value = registeredKeys;
      } else {
        songKeyInput.value = inferSongKey(await fetchChords(params.url)) || "C";
        keyTimelineElement.style.fontStyle = "italic";
      }
    }
    const songKeyTimeline = toSongKeyTimeline(songKeyInput.value);
    keyTimelineElement.setSongKeyTimeline(songKeyTimeline);
    widgetElement = SongleWidgetAPI.createSongleWidgetElement({
      api: newApiKey(),
      videoPlayerSizeW: "auto",
      videoPlayerSizeH: "auto",
      songleWidgetSizeW: "auto",
      ...otherParams
    });
    headerElement.classList.remove("closed");
    rootElement.insertBefore(widgetElement, keyTimelineElement);
    window.onSongleWidgetReady = (apiKey, songleWidget) => {
      console.info(`Songle Widget API ${apiKey} ready`);
      const { song } = widget = songleWidget;
      PianoKeyboard.setSongTitleToDocument(`${song.title} by ${song.artist.name}`);
      const duration = widget.duration.milliseconds;
      const timePosition = widget.position.milliseconds;
      keyTimelineElement.setSongKeyTimeline(songKeyTimeline, duration);
      durationElement.textContent = `${Math.floor(duration)}`;
      positionElement.textContent = `${Math.floor(timePosition)}`;
      if( widget.mode === SongleWidgetAPI.NN_VIDEO_MODE ) {
        // Cancel the delay in Niconico Video
        widget.setAllEventTimingOffset(-100);
        widget.eventPollingInterval = 1; // [ms]
      }
      widget.volume = volumeElement.value = SongleWidgetAPI.computeAverageVolume(widget);
      widget.on("chordPlay", (event) => {
        const chordSymbol = event.chord.name;
        chordElement.textContent = chordSymbol;
        const cl = chordElement.classList;
        const ncClass = "nonChord";
        if( chordSymbol === "N" ) {
          cl.add(ncClass);
        } else {
          cl.remove(ncClass);
          !cl.length && chordElement.removeAttribute("class");
        }
        if (autoChordPlayCheckbox.checked) {
          chordView.model.parseText(chordSymbol) || chordView.clear();
          chordView.start();
        }
      });
      widget.on("beatPlay", (event) => {
        const numerator = event.bar.beats.length || 4;
        const beatPosition = event.beat.position;
        onChangeBeat?.(beatPosition - 1, numerator);
        if (autoChordPlayCheckbox.checked) {
          chordView.start();
        }
        const timePosition = widget.position.milliseconds;
        positionElement.textContent = `${Math.floor(timePosition)}`;
        bpmElement.textContent = `${Math.round(event.beat.bpm)}`;
        tempoElement.style.display = null;
        songKeyTimeline?.handleBeatPlay(timePosition);
      });
      const handleSeek = () => {
        bpmElement.textContent = `${Math.round(widget.bpm)}`;
        const timePosition = widget.position.milliseconds;
        positionElement.textContent = `${Math.floor(timePosition)}`;
        songKeyTimeline && setTimeout(() => songKeyTimeline.handleSeek(timePosition), 0);
      };
      widget.on("seek", handleSeek);
      widget.on("play", handleSeek);
      widget.on("pause", () => { chordView.stop(); });
      widget.on("finish", () => {
        chordView.stop();
        chordElement.textContent = "";
      });
      onReady?.();
    };
    window.onSongleWidgetError = (apiKey, songleWidget) => {
      const { status } = widget = songleWidget;
      showSongleError(apiKey, status);
    };
  };
  const params = {
    url: undefined,
    songKeyTimelineText: searchParams.get("keysig") ?? searchParams.get("key") ?? "",
    songStartAt: searchParams.get("at"),
    songAutoPlay: searchParams.get("autoplay"),
    songAutoLoop: searchParams.get("loop"),
  };
  enterButton?.addEventListener("click", () => {
    if( !urlInput.reportValidity() ) {
      return;
    }
    let url = urlInput.value;
    try {
      // Decode if percent-encoded URL entered (such as the content URL copied from Songle URL)
      url = decodeURIComponent(url);
      if (url.startsWith(SONGLE_SONG_URL_PREFIX)) {
        url = url.replace(SONGLE_SONG_URL_PREFIX, "");
      } else if (url.startsWith(HTTPS_URL_PREFIX)) {
        url = url.replace(HTTPS_URL_PREFIX, "");
      }
    } catch (error) {
      console.error(error);
    }
    params.url = url;
    params.songKeyTimelineText = songKeyInput.value;
    open(params);
  });
  (params.url = searchParams.get("songle") ?? searchParams.get("url")) && open(params);
};
