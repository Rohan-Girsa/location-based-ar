var PLACES = [
  { name: "Chest 1", lat: 28.411978, lng: 77.109146 },
  { name: "Chest 2", lat: 28.412189, lng: 77.109486 },
  { name: "Chest 3", lat: 28.41236, lng: 77.109199 },
  { name: "Chest 4", lat: 28.412559, lng: 77.109104 },
  { name: "Chest 5", lat: 28.409375, lng: 77.109199 },
  { name: "Chest 6", lat: 28.437229, lng: 77.101551 },
  { name: "Chest 7", lat: 28.632479, lng: 77.086509 },
  { name: "Chest 8", lat: 28.681455, lng: 77.054366 },
  { name: "Chest 9", lat: 28.816395, lng: 84.46389 },
  { name: "Chest 10", lat: 28.436349, lng: 77.040305 },
];

var MODEL_URL = "./assets/treasure-chest/tc-2.glb";
var MODEL_SCALE = "3.5 1.8 2.3";
var MUSIC_URL = "./assets/background.mp3";
var GLOW_URL = "./assets/yellow-glow.png";
var REWARD_URL = "./assets/reward.png";

// ── Prize config ──────────────────────────────────────────────────────────────
var PRIZES = ["Airtime 10", "Airtime 30", "10 Mb Data", "50 Mb Data", "You've won a pen"];
var LOSE_MESSAGE = "Better Luck Next Time!";
var WIN_PROBABILITY = 0.30;

var ANIM_INDEX = 0;
var ANIM_START_TIME = 0.75;
var ANIM_END_TIME = null;

var SPIN_SPEED = 0.01;
var ZOOM_DISTANCE = 8.5;
var ZOOM_DURATION = 0.6;
var RETURN_DELAY = 5.0;

// ── Glow config ───────────────────────────────────────────────────────────────
var GLOW_LOCAL_Y = 1.1;
var GLOW_LOCAL_Z = -0.25;
var GLOW_LOCAL_SZ = 1.1;
var GLOW_FADE_IN = 0.08;
var GLOW_FADE_OUT = 0.5;

// ── Reward config (model-local units) ────────────────────────────────────────
var REWARD_SQUEEZE_START_Y = 0.50;
var REWARD_SQUEEZE_START_Z = -0.45;
var REWARD_SQUEEZE_END_Z = 0.2;
var REWARD_SQUEEZE_START_SZ = 0.01;
var REWARD_SQUEEZE_END_SY = 0.48;
var REWARD_SQUEEZE_END_SZ = 1.20;
var REWARD_SQUEEZE_DUR = 0.9;

var REWARD_ARC_PEAK_Y = 0.50;
var REWARD_ARC_FWD_Z = 0.2;
var REWARD_ARC_DUR = 0.01;

var REWARD_LAND_Y = 0.50;
var REWARD_LAND_Z = -0.5;
var REWARD_FALL_DUR = 0.01;

var REWARD_BOUNCE_H = 0.0;
var REWARD_BOUNCE_DUR = 0.01;

var REWARD_FADEOUT_DUR = 0.5;

// ── Canvas texture: draws reward.png + prize text baked in ───────────────────
// Returns a data-URL string you can use as the src of an <a-image>.
// The reward image is loaded once and cached.
function buildRewardCanvas(prizeText, callback) {
  var W = 512, H = 256;
  var PAD = 24; // horizontal padding so text never touches edges
  var MAX_W = W - PAD * 2;

  // Shrinks font until text fits within MAX_W, returns final font string
  function fitFont(ctx, text, maxSize, minSize) {
    for (var size = maxSize; size >= minSize; size -= 2) {
      ctx.font = "bold " + size + "px Arial";
      if (ctx.measureText(text).width <= MAX_W) return ctx.font;
    }
    return "bold " + minSize + "px Arial"; // still clipped but at min size
  }

  function draw() {
    var canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext("2d");

    // Clip to canvas bounds so nothing ever overflows
    ctx.beginPath();
    ctx.rect(PAD, 0, MAX_W, H);
    ctx.clip();

    // Fully transparent background — only text is drawn
    ctx.clearRect(0, 0, W, H);

    var isWin = prizeText !== LOSE_MESSAGE;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Text shadow for readability against any background
    ctx.shadowColor = "rgba(0,0,0,0.9)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;

    if (isWin) {
      // "YOU WON" line — fixed size, always fits
      ctx.font = fitFont(ctx, "🎉 YOU WON!", 44, 18);
      ctx.fillStyle = "#FFD700";
      ctx.fillText("🎉 YOU WON!", W / 2, H / 2 - 30);
      // Prize value — shrink to fit
      ctx.font = fitFont(ctx, prizeText, 52, 18);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(prizeText, W / 2, H / 2 + 36);
    } else {
      // Lose message — shrink to fit
      ctx.font = fitFont(ctx, prizeText, 40, 18);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(prizeText, W / 2, H / 2);
    }

    callback(canvas.toDataURL("image/png"));
  }

  draw();
}

// ─────────────────────────────────────────────────────────────────────────────
AFRAME.registerComponent("chest-spin", {

  init: function () {
    var self = this;
    var el = this.el;

    self._mixer = null;
    self._action = null;
    self._state = "idle";

    self._zoomElapsed = 0;
    self._waitElapsed = 0;
    self._localOrigin = null;
    self._localZoomTarget = null;
    self._localZoomed = null;

    self._glowEl = null;
    self._rewardEl = null;
    self._rewardOverlayEl = null;
    self._currentPrize = null;

    self._glowPhase = "off";
    self._glowElapsed = 0;

    self._rewardPhase = "off";
    self._rewardElapsed = 0;

    el.addEventListener("model-loaded", function () {
      var mesh = el.getObject3D("mesh");
      var clips = (mesh && mesh.animations) || [];
      if (!clips.length) {
        var mdl = el.components["gltf-model"] && el.components["gltf-model"].model;
        if (mdl) clips = mdl.animations || [];
      }
      if (!clips.length) { console.warn("[chest-spin] No animations"); return; }

      self._mixer = new THREE.AnimationMixer(mesh);
      var clip = clips[ANIM_INDEX] || clips[0];
      self._action = self._mixer.clipAction(clip);
      self._action.loop = THREE.LoopOnce;
      self._action.clampWhenFinished = true;

      self._mixer.addEventListener("finished", function () {
        if (self._state === "playing") {
          self._state = "waiting"; self._waitElapsed = 0;
        }
      });
      console.log("[chest-spin] Ready:", clip.name, clip.duration.toFixed(2) + "s");
    });

    ["mousedown", "touchstart", "touchmove", "touchend"].forEach(function (evt) {
      el.addEventListener(evt, function (e) { e.stopPropagation(); });
    });
  },

  setGlow: function (el) { this._glowEl = el; },
  setReward: function (el, overlayEl) {
    this._rewardEl = el;
    this._rewardOverlayEl = overlayEl || null;
  },

  // ── Prize selection ───────────────────────────────────────────────────────
  _selectPrize: function () {
    if (Math.random() < WIN_PROBABILITY) {
      return PRIZES[Math.floor(Math.random() * PRIZES.length)];
    }
    return LOSE_MESSAGE;
  },

  // ─────────────────────────────────────────────────────────────────────────
  activate: function () {
    console.log("[chest-spin] activate state=%s mixer=%s", this._state, !!this._mixer);
    if (this._state !== "idle" && this._state !== "done") return;
    if (!this._mixer || !this._action) { console.warn("[chest-spin] Not ready"); return; }

    var el = this.el;
    var scene = document.querySelector("a-scene");
    var camera = scene && scene.camera;
    if (!camera) return;

    // Pick prize and set canvas text on the overlay (reward.png stays untouched)
    this._currentPrize = this._selectPrize();
    console.log("[chest-spin] Prize:", this._currentPrize);
    var overlayEl = this._rewardOverlayEl;
    var prize = this._currentPrize;
    buildRewardCanvas(prize, function (dataUrl) {
      if (overlayEl) overlayEl.setAttribute("src", dataUrl);
    });

    this._localOrigin = el.object3D.position.clone();

    var chestWP = new THREE.Vector3();
    el.object3D.getWorldPosition(chestWP);
    var camWP = new THREE.Vector3();
    camera.getWorldPosition(camWP);
    var dir = new THREE.Vector3(camWP.x - chestWP.x, 0, camWP.z - chestWP.z).normalize();
    el.object3D.rotation.set(0, Math.atan2(dir.x, dir.z), 0);

    var toCamera = new THREE.Vector3().subVectors(camWP, chestWP);
    var move = Math.max(0, toCamera.length() - ZOOM_DISTANCE);
    var wTarget = chestWP.clone().addScaledVector(toCamera.normalize(), move);
    var parent = el.object3D.parent;
    if (parent) wTarget.applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert());
    this._localZoomTarget = wTarget;

    this._action.stop();
    this._action.reset();
    this._killGlow();
    this._killReward();

    this._state = "zoomIn"; this._zoomElapsed = 0;
  },

  _easeOut: function (t) { return 1 - Math.pow(1 - t, 3); },

  // ── Glow ─────────────────────────────────────────────────────────────────
  _startGlow: function () {
    if (!this._glowEl) return;
    this._glowPhase = "in"; this._glowElapsed = 0;
    this._glowEl.setAttribute("visible", true);
    this._glowEl.setAttribute("opacity", 0);
  },

  _killGlow: function () {
    if (!this._glowEl) return;
    this._glowPhase = "out"; this._glowElapsed = 0;
  },

  _tickGlow: function (dt) {
    if (!this._glowEl || this._glowPhase === "off") return;
    this._glowElapsed += dt;

    if (this._glowPhase === "in") {
      var op = Math.min(this._glowElapsed / GLOW_FADE_IN, 1);
      this._glowEl.setAttribute("opacity", op);
      if (op >= 1) { this._glowPhase = "hold"; this._glowElapsed = 0; }

    } else if (this._glowPhase === "hold") {
      var pulse = 0.6 + 0.4 * Math.abs(Math.sin(this._glowElapsed * 2.5));
      this._glowEl.setAttribute("opacity", pulse);

    } else if (this._glowPhase === "out") {
      var op2 = 1 - Math.min(this._glowElapsed / GLOW_FADE_OUT, 1);
      this._glowEl.setAttribute("opacity", op2);
      if (op2 <= 0) {
        this._glowEl.setAttribute("visible", false);
        this._glowPhase = "off";
      }
    }
  },

  // ── Reward ────────────────────────────────────────────────────────────────
  _startReward: function () {
    if (!this._rewardEl) return;
    this._rewardPhase = "squeeze";
    this._rewardElapsed = 0;
    this._rewardEl.setAttribute("visible", true);
    this._rewardEl.setAttribute("opacity", 0);
    this._rewardEl.object3D.scale.set(
      REWARD_SQUEEZE_START_SZ, REWARD_SQUEEZE_START_SZ, REWARD_SQUEEZE_START_SZ);
    this._rewardEl.setAttribute("position",
      "0 " + REWARD_SQUEEZE_START_Y + " " + REWARD_SQUEEZE_START_Z);
    if (this._rewardOverlayEl) {
      this._rewardOverlayEl.setAttribute("visible", true);
      this._rewardOverlayEl.setAttribute("opacity", 0);
      this._rewardOverlayEl.object3D.scale.set(
        REWARD_SQUEEZE_START_SZ, REWARD_SQUEEZE_START_SZ, REWARD_SQUEEZE_START_SZ);
      this._rewardOverlayEl.setAttribute("position",
        "0 " + REWARD_SQUEEZE_START_Y + " " + (REWARD_SQUEEZE_START_Z + 0.01));
    }
  },

  _killReward: function () {
    if (!this._rewardEl) return;
    if (this._rewardPhase !== "off") {
      this._rewardPhase = "fadeOut"; this._rewardElapsed = 0;
    }
  },

  _tickReward: function (dt) {
    if (!this._rewardEl || this._rewardPhase === "off") return;
    this._rewardElapsed += dt;
    var t, et, y, z, sz;

    if (this._rewardPhase === "squeeze") {
      t = Math.min(this._rewardElapsed / REWARD_SQUEEZE_DUR, 1);
      et = this._easeOut(t);
      sz = REWARD_SQUEEZE_START_SZ + (REWARD_SQUEEZE_END_SZ - REWARD_SQUEEZE_START_SZ) * et;
      y = REWARD_SQUEEZE_START_Y + 0.25 * et;
      z = REWARD_SQUEEZE_START_Z + (REWARD_SQUEEZE_END_Z - REWARD_SQUEEZE_START_Z) * et;
      var op = Math.min(et * 2.5, 1);
      this._rewardEl.object3D.scale.set(sz, sz, sz);
      this._rewardEl.setAttribute("opacity", op);
      this._rewardEl.setAttribute("position", "0 " + y.toFixed(3) + " " + z.toFixed(3));
      if (this._rewardOverlayEl) {
        this._rewardOverlayEl.object3D.scale.set(sz, sz, sz);
        this._rewardOverlayEl.setAttribute("opacity", op);
        this._rewardOverlayEl.setAttribute("position", "0 " + y.toFixed(3) + " " + (parseFloat(z) + 0.01).toFixed(3));
      }

      if (t >= 1) { this._rewardPhase = "arc"; this._rewardElapsed = 0; }

    } else if (this._rewardPhase === "arc") {
      t = Math.min(this._rewardElapsed / REWARD_ARC_DUR, 1);
      et = this._easeOut(t);
      var startY = REWARD_SQUEEZE_START_Y + 0.25;
      y = startY + (REWARD_ARC_PEAK_Y - startY) * et;
      z = REWARD_SQUEEZE_END_Z + (REWARD_ARC_FWD_Z - REWARD_SQUEEZE_END_Z) * et;
      this._rewardEl.setAttribute("position", "0 " + y.toFixed(3) + " " + z.toFixed(3));

      if (t >= 1) { this._rewardPhase = "fall"; this._rewardElapsed = 0; }

    } else if (this._rewardPhase === "fall") {
      t = Math.min(this._rewardElapsed / REWARD_FALL_DUR, 1);
      var ft = t * t;
      y = REWARD_ARC_PEAK_Y + (REWARD_LAND_Y - REWARD_ARC_PEAK_Y) * ft;
      z = REWARD_ARC_FWD_Z + (REWARD_LAND_Z - REWARD_ARC_FWD_Z) * t;
      this._rewardEl.setAttribute("position", "0 " + y.toFixed(3) + " " + z.toFixed(3));

      if (t >= 1) { this._rewardPhase = "bounce"; this._rewardElapsed = 0; }

    } else if (this._rewardPhase === "bounce") {
      t = Math.min(this._rewardElapsed / REWARD_BOUNCE_DUR, 1);
      y = REWARD_LAND_Y + REWARD_BOUNCE_H * Math.sin(t * Math.PI);
      this._rewardEl.setAttribute("position",
        "0 " + y.toFixed(3) + " " + REWARD_LAND_Z.toFixed(3));

      if (t >= 1) { this._rewardPhase = "settle"; this._rewardElapsed = 0; }

    } else if (this._rewardPhase === "settle") {
      var bob = Math.sin(this._rewardElapsed * 1.8) * 0.08;
      this._rewardEl.setAttribute("position",
        "0 " + (REWARD_LAND_Y + bob).toFixed(3) + " " + REWARD_LAND_Z.toFixed(3));
      if (this._rewardOverlayEl) {
        this._rewardOverlayEl.setAttribute("position",
          "0 " + (REWARD_LAND_Y + bob).toFixed(3) + " " + (REWARD_LAND_Z + 0.01).toFixed(3));
      }

    } else if (this._rewardPhase === "fadeOut") {
      var op = 1 - Math.min(this._rewardElapsed / REWARD_FADEOUT_DUR, 1);
      this._rewardEl.setAttribute("opacity", op);
      if (this._rewardOverlayEl) this._rewardOverlayEl.setAttribute("opacity", op);
      if (op <= 0) {
        this._rewardEl.setAttribute("visible", false);
        this._rewardEl.object3D.scale.set(
          REWARD_SQUEEZE_END_SZ, REWARD_SQUEEZE_END_SZ, REWARD_SQUEEZE_END_SZ);
        if (this._rewardOverlayEl) this._rewardOverlayEl.setAttribute("visible", false);
        this._rewardPhase = "off";
      }
    }
  },

  // ── Tick ──────────────────────────────────────────────────────────────────
  tick: function (time, timeDelta) {
    var dt = Math.min(timeDelta / 1000, 0.1);
    var el = this.el;

    this._tickGlow(dt);
    this._tickReward(dt);

    if (this._state === "zoomIn") {
      this._zoomElapsed += dt;
      var t = Math.min(this._zoomElapsed / ZOOM_DURATION, 1);
      el.object3D.position.lerpVectors(
        this._localOrigin, this._localZoomTarget, this._easeOut(t));
      el.object3D.rotation.x = 0; el.object3D.rotation.z = 0;

      if (t >= 1) {
        this._localZoomed = el.object3D.position.clone();
        this._state = "playing";
        this._action.reset();
        this._action.time = ANIM_START_TIME;
        this._action.timeScale = 1;
        if (ANIM_END_TIME !== null) this._action.setDuration(ANIM_END_TIME - ANIM_START_TIME);
        this._action.play();
        this._startGlow();

        var self = this;
        setTimeout(function () {
          if (self._state === "playing" || self._state === "waiting") {
            self._startReward();
          }
        }, 1200);
      }
      return;
    }

    if (this._state === "playing") {
      if (this._mixer) this._mixer.update(dt);
      el.object3D.rotation.x = 0; el.object3D.rotation.z = 0;
      return;
    }

    if (this._state === "waiting") {
      this._waitElapsed += dt;
      if (this._waitElapsed >= RETURN_DELAY) {
        this._state = "zoomOut"; this._zoomElapsed = 0;
        this._killGlow();
        this._killReward();
      }
      el.object3D.rotation.x = 0; el.object3D.rotation.z = 0;
      return;
    }

    if (this._state === "zoomOut") {
      this._zoomElapsed += dt;
      var t2 = Math.min(this._zoomElapsed / ZOOM_DURATION, 1);
      el.object3D.position.lerpVectors(
        this._localZoomed, this._localOrigin, this._easeOut(t2));
      el.object3D.rotation.x = 0; el.object3D.rotation.z = 0;

      if (t2 >= 1) {
        el.object3D.position.copy(this._localOrigin);
        this._action.stop(); this._action.reset();
        this._state = "done";
      }
      return;
    }

    if (this._state === "idle") {
      el.object3D.rotation.y += SPIN_SPEED;
      el.object3D.rotation.x = 0; el.object3D.rotation.z = 0;
    }
  },
});

// ─── Camera freeze fix ───────────────────────────────────────────────────────
function installCameraFreezeFix() {
  var scene = document.querySelector("a-scene");
  function blockIfHit(e) {
    var cursorEl = scene.querySelector("[cursor]");
    if (!cursorEl) return;
    var rc = cursorEl.components && cursorEl.components.raycaster;
    if (rc && rc.intersectedEls && rc.intersectedEls.length > 0) {
      e.preventDefault(); e.stopPropagation();
    }
  }
  function attachToCanvas() {
    var canvas = scene && scene.canvas;
    if (!canvas) { setTimeout(attachToCanvas, 200); return; }
    canvas.addEventListener("touchstart", blockIfHit, { capture: true, passive: false });
    canvas.addEventListener("mousedown", blockIfHit, { capture: true, passive: false });
  }
  if (scene.hasLoaded) attachToCanvas();
  else scene.addEventListener("loaded", attachToCanvas);
}

// ─── GPS status ──────────────────────────────────────────────────────────────
function updateGPSStatus(msg) {
  document.getElementById("gps-status").innerText = msg;
}

// ─── Background music ────────────────────────────────────────────────────────
var _bgAudio = null, _bgStarted = false;
function playBackgroundMusic() {
  if (_bgStarted) return;
  _bgStarted = true;
  _bgAudio = new Audio(MUSIC_URL);
  _bgAudio.loop = true; _bgAudio.volume = 0.6;
  var p = _bgAudio.play();
  if (p) p.catch(function () {
    function ong() { _bgAudio.play(); }
    document.addEventListener("touchstart", ong, { once: true });
    document.addEventListener("click", ong, { once: true });
  });
}

// ─── Place chests ─────────────────────────────────────────────────────────────
var scenePlaced = false;

function renderPlaces() {
  if (scenePlaced) return;
  scenePlaced = true;
  // playBackgroundMusic();

  var scene = document.querySelector("a-scene");

  PLACES.forEach(function (place) {
    var entity = document.createElement("a-entity");
    entity.setAttribute("gps-entity-place",
      "latitude: " + place.lat + "; longitude: " + place.lng + ";");
    entity.setAttribute("gltf-model", MODEL_URL);
    entity.setAttribute("scale", MODEL_SCALE);
    entity.setAttribute("chest-spin", "");
    entity.setAttribute("class", "clickable");

    // ── Hitbox ──────────────────────────────────────────────────────────────
    var hitbox = document.createElement("a-box");
    hitbox.setAttribute("width", 2.5);
    hitbox.setAttribute("height", 1.8);
    hitbox.setAttribute("depth", 2.0);
    hitbox.setAttribute("position", "0 0.9 0");
    hitbox.setAttribute("opacity", 0);
    hitbox.setAttribute("transparent", true);
    hitbox.setAttribute("class", "clickable");
    hitbox.setAttribute("material", "shader: flat; side: double;");

    hitbox.addEventListener("click", function (e) {
      e.stopPropagation();
      if (e.detail && e.detail.mouseEvent) {
        e.detail.mouseEvent.stopPropagation();
        e.detail.mouseEvent.preventDefault();
      }
      console.log("[hitbox] clicked:", place.name);
      var spinComp = entity.components["chest-spin"];
      if (spinComp) spinComp.activate();
      else console.warn("[hitbox] chest-spin not found");
    });

    // ── Glow ─────────────────────────────────────────────────────────────────
    var glowEl = document.createElement("a-image");
    glowEl.setAttribute("src", GLOW_URL);
    glowEl.setAttribute("width", GLOW_LOCAL_SZ);
    glowEl.setAttribute("height", GLOW_LOCAL_SZ);
    glowEl.setAttribute("position", "0 " + GLOW_LOCAL_Y + " " + GLOW_LOCAL_Z);
    glowEl.setAttribute("opacity", 0);
    glowEl.setAttribute("visible", false);
    glowEl.setAttribute("look-at", "[gps-camera]");
    glowEl.setAttribute("material",
      "src:" + GLOW_URL +
      "; transparent:true; depthTest:false; blending:additive; renderOrder:999;");

    // ── Reward background image (reward.png — never changes) ─────────────────
    var rewardEl = document.createElement("a-image");
    rewardEl.setAttribute("src", REWARD_URL);
    rewardEl.setAttribute("width", REWARD_SQUEEZE_END_SZ);
    rewardEl.setAttribute("height", REWARD_SQUEEZE_END_SY);
    rewardEl.setAttribute("position", "0 " + REWARD_SQUEEZE_START_Y + " 0");
    rewardEl.setAttribute("opacity", 0);
    rewardEl.setAttribute("visible", false);
    rewardEl.setAttribute("look-at", "[gps-camera]");
    rewardEl.setAttribute("material",
      "src:" + REWARD_URL +
      "; transparent:true; depthTest:false; renderOrder:1000;");

    // ── Reward text overlay (transparent canvas with prize text on top) ───────
    var rewardOverlayEl = document.createElement("a-image");
    rewardOverlayEl.setAttribute("width", REWARD_SQUEEZE_END_SZ);
    rewardOverlayEl.setAttribute("height", REWARD_SQUEEZE_END_SY);
    rewardOverlayEl.setAttribute("position", "0 " + REWARD_SQUEEZE_START_Y + " 0.01");
    rewardOverlayEl.setAttribute("opacity", 0);
    rewardOverlayEl.setAttribute("visible", false);
    rewardOverlayEl.setAttribute("look-at", "[gps-camera]");
    rewardOverlayEl.setAttribute("material",
      "transparent:true; depthTest:false; renderOrder:1001;");

    entity.appendChild(hitbox);
    entity.appendChild(glowEl);
    entity.appendChild(rewardEl);
    entity.appendChild(rewardOverlayEl);
    scene.appendChild(entity);

    setTimeout(function () {
      var spinComp = entity.components["chest-spin"];
      if (spinComp) {
        // spinComp.setGlow(glowEl);
        spinComp.setReward(rewardEl, rewardOverlayEl);
        console.log("[renderPlaces] sprites wired:", place.name);
      }
    }, 200);
  });
}

// ─── Boot ────────────────────────────────────────────────────────────────────
window.onload = function () {
  installCameraFreezeFix();

  if (!navigator.geolocation) {
    updateGPSStatus("❌ Geolocation not supported by this browser.");
    return;
  }

  updateGPSStatus("📡 Acquiring GPS...");
  var watchId = null;

  function startWatch() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = navigator.geolocation.watchPosition(
      function (position) {
        updateGPSStatus(
          "✅ GPS locked  |  " + position.coords.latitude.toFixed(6) +
          ", " + position.coords.longitude.toFixed(6) +
          "  (±" + Math.round(position.coords.accuracy) + " m)"
        );
        renderPlaces();
      },
      function (err) {
        if (err.code === 1) updateGPSStatus("❌ Permission denied.");
        else if (err.code === 2) { updateGPSStatus("⚠️ Position unavailable – retrying…"); setTimeout(startWatch, 3000); }
        else if (err.code === 3) { updateGPSStatus("⏳ GPS timeout – retrying…"); setTimeout(startWatch, 1000); }
        else updateGPSStatus("❌ GPS error: " + err.message);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }
    );
  }
  startWatch();
};