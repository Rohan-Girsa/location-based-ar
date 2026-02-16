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
];

var MODEL_URL = "./assets/treasure-chest/tc-2.glb";
var MODEL_SCALE = "4.5 2.0 2.8";


var ANIM_INDEX = 0;
var ANIM_START_TIME = 0.75;
var ANIM_END_TIME = null;


var SPIN_SPEED = 0.01;


AFRAME.registerComponent("chest-spin", {
  init: function () {
    var el = this.el;
    var self = this;


    self._mixer = null;
    self._action = null;
    self._isPlaying = false;
    self._clock = new THREE.Clock();


    el.addEventListener("model-loaded", function () {
      var model = el.getObject3D("mesh");
      if (!model) return;

      var clips = model.animations || [];


      if (!clips.length) {
        var gltfObj =
          el.components["gltf-model"] && el.components["gltf-model"].model;
        if (gltfObj) clips = gltfObj.animations || [];
      }

      if (!clips.length) {
        console.warn("chest-spin: no animations found in GLB");
        return;
      }

      self._mixer = new THREE.AnimationMixer(model);
      var clip = clips[ANIM_INDEX] || clips[0];
      self._action = self._mixer.clipAction(clip);


      self._action.loop = THREE.LoopOnce;
      self._action.clampWhenFinished = true;


      self._mixer.addEventListener("finished", function () {
        self._isPlaying = false;

        self._action.reset();
        self._action.stop();
      });
    });


    ["mousedown", "touchstart", "touchmove", "touchend"].forEach(
      function (evt) {
        el.addEventListener(evt, function (e) {
          e.stopPropagation();
        });
      },
    );
  },


  playAnimation: function () {
    if (!this._action || this._isPlaying) return;

    this._isPlaying = true;
    this._action.reset();
    this._action.time = ANIM_START_TIME;


    if (ANIM_END_TIME !== null) {
      this._action.setDuration(ANIM_END_TIME - ANIM_START_TIME);
    } else {
      this._action.timeScale = 1;
    }

    this._action.play();
  },

  tick: function () {

    if (this._mixer && this._isPlaying) {
      var delta = this._clock.getDelta();
      this._mixer.update(delta);
    } else {
      this._clock.getDelta();
    }


    if (!this._isPlaying) {
      this.el.object3D.rotation.y += SPIN_SPEED;
    }


    this.el.object3D.rotation.x = 0;
    this.el.object3D.rotation.z = 0;
  },
});

function installCameraFreezeFix() {
  var scene = document.querySelector("a-scene");

  function blockIfHit(e) {
    var camera = scene && scene.camera;
    if (!camera) return;

    var raycasterComp = scene.querySelector("[gps-camera]");
    if (!raycasterComp) return;

    var rc = scene.components && scene.components.raycaster;

    var cursorEl = scene.querySelector("[cursor]");
    if (cursorEl) {
      var rcComp = cursorEl.components && cursorEl.components.raycaster;
      if (rcComp && rcComp.intersectedEls && rcComp.intersectedEls.length > 0) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  }


  function attachToCanvas() {
    var canvas = scene && scene.canvas;
    if (!canvas) {
      setTimeout(attachToCanvas, 200);
      return;
    }

    canvas.addEventListener("touchstart", blockIfHit, {
      capture: true,
      passive: false,
    });
    canvas.addEventListener("mousedown", blockIfHit, {
      capture: true,
      passive: false,
    });
  }

  if (scene.hasLoaded) {
    attachToCanvas();
  } else {
    scene.addEventListener("loaded", attachToCanvas);
  }
}


function updateGPSStatus(msg) {
  document.getElementById("gps-status").innerText = msg;
}


var scenePlaced = false;

function renderPlaces() {
  if (scenePlaced) return;
  scenePlaced = true;

  var scene = document.querySelector("a-scene");

  PLACES.forEach(function (place) {
    var entity = document.createElement("a-entity");

    entity.setAttribute(
      "gps-entity-place",
      "latitude: " + place.lat + "; longitude: " + place.lng + ";",
    );
    entity.setAttribute("gltf-model", MODEL_URL);
    entity.setAttribute("scale", MODEL_SCALE);
    entity.setAttribute("chest-spin", "");
    entity.setAttribute("class", "clickable");


    var hitbox = document.createElement("a-box");
    hitbox.setAttribute("height", 1.4);
    hitbox.setAttribute("width", 1.4);
    hitbox.setAttribute("depth", 1.4);
    hitbox.setAttribute("position", "0 0.7 0");
    hitbox.setAttribute("opacity", 0);
    hitbox.setAttribute("transparent", true);
    hitbox.setAttribute("class", "clickable");

    hitbox.addEventListener("click", function (e) {

      e.stopPropagation();
      if (e.detail && e.detail.mouseEvent) {
        e.detail.mouseEvent.stopPropagation();
        e.detail.mouseEvent.preventDefault();
      }


      var spinComp = entity.components["chest-spin"];
      if (spinComp) {
        spinComp.playAnimation();
      } else {

        alert(place.name + " clicked");
      }
    });

    entity.appendChild(hitbox);
    scene.appendChild(entity);
  });
}


window.onload = function () {
  installCameraFreezeFix();

  if (!navigator.geolocation) {
    updateGPSStatus("❌ Geolocation not supported by this browser.");
    return;
  }

  updateGPSStatus("📡 Acquiring GPS...");

  var watchId = null;

  function startWatch() {
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
    }

    watchId = navigator.geolocation.watchPosition(
      function (position) {
        var lat = position.coords.latitude;
        var lng = position.coords.longitude;
        var acc = position.coords.accuracy;

        updateGPSStatus(
          "✅ GPS locked  |  " +
            lat.toFixed(6) +
            ", " +
            lng.toFixed(6) +
            "  (±" +
            Math.round(acc) +
            " m)",
        );

        renderPlaces();
      },
      function (err) {
        if (err.code === 1) {
          updateGPSStatus(
            "❌ Permission denied – allow location in browser/OS settings.",
          );
        } else if (err.code === 2) {
          updateGPSStatus("⚠️ Position unavailable – retrying…");
          setTimeout(startWatch, 3000);
        } else if (err.code === 3) {
          updateGPSStatus("⏳ GPS timeout – retrying…");
          setTimeout(startWatch, 1000);
        } else {
          updateGPSStatus("❌ GPS error: " + err.message);
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
    );
  }

  startWatch();
};
