// youtube.com/iframe_api 대신 내려주는 가짜 플레이어.
// 호출은 window.__yt.calls에 { method, args }로 쌓이고, 만든 플레이어는 window.__yt.players에 있다.
// 시험에서 상황 만들기: player.time = 106.5, player.emit("onStateChange", 0), player.emit("onError", 101)
//
// 진짜 API처럼 onReady 전과 destroy() 뒤에는 재생, 음량 메서드가 없다. 부르면 TypeError를 던지고
// window.__yt.errors에도 남긴다. destroy() 뒤에는 이벤트도 오지 않는다.
// 자동 재생 막힘: window.__yt.blockAutoplay = true면 loadVideoById가 onAutoplayBlocked만 보내고 시작하지 않는다.
// 그다음의 playVideo()는 사용자가 누른 것으로 쳐서 재생한다.
//
// 흉내 내지 않는 것: PLAYING 앞의 UNSTARTED, BUFFERING 이벤트는 보내지 않는다. endSeconds에 닿아도
// ENDED가 저절로 오지 않으므로 시험에서 player.emit("onStateChange", 0)으로 보내야 한다.
(() => {
  const log = (window.__yt = {
    calls: [],
    errors: [],
    players: [],
    blockAutoplay: window.__yt?.blockAutoplay ?? false,
  });
  const State = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

  class Player {
    constructor(target, options = {}) {
      this.options = options;
      this.state = State.UNSTARTED;
      this.ready = false;
      this.destroyed = false;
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
      setTimeout(() => this.deliver("onReady"));
    }

    /** 시험에서 쓰는 것. 상태 이벤트면 상태도 바꾼 뒤 바로 보낸다. */
    emit(name, data) {
      if (this.destroyed) return;
      if (name === "onStateChange") this.state = data;
      this.deliver(name, data);
    }

    // 미뤄 둔 이벤트는 상태를 건드리지 않는다. 그사이에 바뀐 상태를 되돌리면 안 되기 때문이다.
    deliver(name, data) {
      if (this.destroyed) return;
      if (name === "onReady") this.ready = true;
      this.options.events?.[name]?.({ target: this, data });
    }

    assertReady(method) {
      if (this.ready && !this.destroyed) return;
      const error = new TypeError(`player.${method} is not a function`);
      log.errors.push(error.message);
      throw error;
    }

    record(method, args) {
      this.assertReady(method);
      log.calls.push({ method, args });
    }

    change(state) {
      this.state = state;
      setTimeout(() => this.deliver("onStateChange", state));
    }

    select(video, start) {
      this.videoId = typeof video === "string" ? video : video.videoId;
      this.time = (typeof video === "string" ? start : video.startSeconds) ?? 0;
    }

    loadVideoById(video, start) {
      this.record("loadVideoById", [video, start]);
      this.select(video, start);
      if (!log.blockAutoplay) return this.change(State.PLAYING);
      this.state = State.UNSTARTED;
      setTimeout(() => this.deliver("onAutoplayBlocked"));
    }

    cueVideoById(video, start) {
      this.record("cueVideoById", [video, start]);
      this.select(video, start);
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
      this.assertReady("getVolume");
      return this.volume;
    }

    isMuted() {
      this.assertReady("isMuted");
      return this.muted;
    }

    getCurrentTime() {
      this.assertReady("getCurrentTime");
      return this.time;
    }

    getDuration() {
      this.assertReady("getDuration");
      return 240;
    }

    getPlayerState() {
      this.assertReady("getPlayerState");
      return this.state;
    }

    getIframe() {
      return this.iframe;
    }

    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      log.calls.push({ method: "destroy", args: [] });
      this.iframe.remove();
    }
  }

  window.YT = { Player, PlayerState: State, ready: (callback) => callback() };
  setTimeout(() => window.onYouTubeIframeAPIReady?.());
})();
