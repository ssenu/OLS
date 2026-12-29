// youtube.com/iframe_api 대신 내려주는 가짜 플레이어.
// 호출은 window.__yt.calls에 { method, args }로 쌓이고, 만든 플레이어는 window.__yt.players에 있다.
// 시험에서 상황 만들기: player.time = 106.5, player.emit("onStateChange", 0), player.emit("onError", 101)
(() => {
  const log = (window.__yt = { calls: [], players: [] });
  const State = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

  class Player {
    constructor(target, options = {}) {
      this.options = options;
      this.state = State.UNSTARTED;
      this.videoId = options.videoId ?? null;
      this.time = 0;
      this.volume = 100;
      this.muted = false;

      // 진짜 API처럼 대상 요소를 iframe으로 바꾼다.
      const element = typeof target === "string" ? document.getElementById(target) : target;
      this.iframe = document.createElement("iframe");
      this.iframe.id = element.id;
      this.iframe.className = element.className;
      this.iframe.width = String(options.width ?? 640);
      this.iframe.height = String(options.height ?? 390);
      this.iframe.style.border = "0";
      element.replaceWith(this.iframe);

      log.players.push(this);
      setTimeout(() => this.emit("onReady"));
    }

    emit(name, data) {
      if (name === "onStateChange") this.state = data;
      this.options.events?.[name]?.({ target: this, data });
    }

    record(method, args) {
      log.calls.push({ method, args });
    }

    change(state) {
      this.state = state;
      setTimeout(() => this.emit("onStateChange", state));
    }

    loadVideoById(video, start) {
      this.record("loadVideoById", [video, start]);
      this.videoId = typeof video === "string" ? video : video.videoId;
      this.time = (typeof video === "string" ? start : video.startSeconds) ?? 0;
      this.change(State.PLAYING);
    }

    cueVideoById(video, start) {
      this.record("cueVideoById", [video, start]);
      this.videoId = typeof video === "string" ? video : video.videoId;
      this.time = (typeof video === "string" ? start : video.startSeconds) ?? 0;
      this.change(State.CUED);
    }

    playVideo() {
      this.record("playVideo", []);
      this.change(State.PLAYING);
    }

    pauseVideo() {
      this.record("pauseVideo", []);
      this.change(State.PAUSED);
    }

    stopVideo() {
      this.record("stopVideo", []);
      this.change(State.CUED);
    }

    seekTo(seconds, allowSeekAhead) {
      this.record("seekTo", [seconds, allowSeekAhead]);
      this.time = seconds;
    }

    setVolume(volume) {
      this.record("setVolume", [volume]);
      this.volume = volume;
    }

    mute() {
      this.record("mute", []);
      this.muted = true;
    }

    unMute() {
      this.record("unMute", []);
      this.muted = false;
    }

    getVolume() {
      return this.volume;
    }

    isMuted() {
      return this.muted;
    }

    getCurrentTime() {
      return this.time;
    }

    getDuration() {
      return 240;
    }

    getPlayerState() {
      return this.state;
    }

    getIframe() {
      return this.iframe;
    }

    destroy() {
      this.record("destroy", []);
      this.iframe.remove();
    }
  }

  window.YT = { Player, PlayerState: State, ready: (callback) => callback() };
  setTimeout(() => window.onYouTubeIframeAPIReady?.());
})();
