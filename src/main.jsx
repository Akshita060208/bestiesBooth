
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { supabase } from './supabase';

// ==========================================
// FILTERS
// ==========================================

const FILTERS = [
  { id: 'none', label: 'Original' },
  { id: 'mono', label: 'B&W' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'glow', label: 'Soft glow' },
  { id: 'film', label: 'Film' }
];

const filterCss = {
  none: 'none',
  mono: 'grayscale(1) contrast(1.08)',
  vintage: 'sepia(.35) saturate(.8) contrast(.92)',
  warm: 'sepia(.18) saturate(1.22) hue-rotate(-8deg)',
  cool: 'saturate(.88) hue-rotate(12deg) brightness(1.03)',
  sepia: 'sepia(.78) contrast(.95)',
  glow: 'brightness(1.12) saturate(.82)',
  film: 'contrast(1.12) saturate(.78) sepia(.16)'
};

const emptyPoses = () =>
  Array.from({ length: 4 }, () => ({
    mine: null,
    theirs: null
  }));

// ==========================================
// MAIN APP
// ==========================================

function App() {

  const [poses, setPoses] = useState(emptyPoses);
  const [filter, setFilter] = useState('none');

  const [cameraOpen, setCameraOpen] = useState(false);
  const [activePose, setActivePose] = useState(0);
  const [countdown, setCountdown] = useState(null);

  const [name, setName] = useState('YOUR NAME');
  const [friend, setFriend] = useState('YOUR BESTIE');
  const [caption, setCaption] = useState(
    'A LITTLE CLOSER, EVEN FROM FAR AWAY'
  );

  const [musicOpen, setMusicOpen] = useState(false);
  const [error, setError] = useState('');

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const canvasRef = useRef(null);
  const capturingRef = useRef(false);

  // ==========================================
  // ROOM AND FRIEND SETTINGS
  // ==========================================

  const params = new URLSearchParams(window.location.search);

  const [roomId, setRoomId] = useState(params.get('room'));

  const [isFriend, setIsFriend] = useState(
    params.get('side') === 'friend'
  );

  const [shareLink, setShareLink] = useState('');
  const [syncStatus, setSyncStatus] = useState('Not connected');

  const mySide = isFriend ? 'theirs' : 'mine';

  const allDone = poses.every(
    p => p.mine && p.theirs
  );

  // ==========================================
  // UPDATE PHOTO POSES
  // ==========================================

  function updatePose(index, key, value) {

    if (
      index < 0 ||
      index > 3 ||
      !['mine', 'theirs'].includes(key)
    ) return;

    setPoses(old =>
      old.map((p, i) =>
        i === index
          ? { ...p, [key]: value }
          : p
      )
    );
  }

  function findNextEmptyPose(side, startIndex = 0, currentPoses = poses) {

    for (let i = startIndex; i < 4; i++) {
      if (!currentPoses[i][side]) return i;
    }

    for (let i = 0; i < startIndex; i++) {
      if (!currentPoses[i][side]) return i;
    }

    return -1;
  }

  // ==========================================
  // CAMERA
  // ==========================================

  async function startCamera() {

    setError('');

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access requires HTTPS or localhost.');
      return;
    }

    try {

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });

      streamRef.current = stream;
      setCameraOpen(true);

    } catch (err) {

      console.error('Camera error:', err);

      setError(
        'Camera permission was blocked. Allow camera access in your browser settings.'
      );
    }
  }

  useEffect(() => {

    if (!cameraOpen || !videoRef.current || !streamRef.current) return;

    const video = videoRef.current;

    video.srcObject = streamRef.current;

    video.play().catch(err => {
      console.error('Video playback error:', err);
    });

  }, [cameraOpen]);

  function stopCamera() {

    streamRef.current?.getTracks().forEach(track => {
      track.stop();
    });

    streamRef.current = null;
    setCameraOpen(false);
  }

  useEffect(() => {

    return () => {
      streamRef.current?.getTracks().forEach(track => {
        track.stop();
      });
    };

  }, []);

  // ==========================================
  // CREATE SHAREABLE ROOM
  // ==========================================

  async function createRoom() {

    try {

      const id = crypto.randomUUID();

      const link =
        `${window.location.origin}${window.location.pathname}` +
        `?room=${id}&side=friend`;

      setRoomId(id);
      setShareLink(link);
      setSyncStatus('Room created');

      try {
        await navigator.clipboard.writeText(link);
      } catch {
        // The link remains visible if clipboard access is blocked.
      }

    } catch (err) {

      console.error(err);
      setError('Could not create room. Please try again.');

    }
  }

  async function copyShareLink() {

    try {

      await navigator.clipboard.writeText(shareLink);
      setSyncStatus('Link copied ✓');

    } catch (err) {

      console.error(err);
      setError('Could not copy link. Please copy it manually.');

    }
  }

  // ==========================================
  // UPLOAD PHOTO TO SUPABASE
  // ==========================================

  async function syncPhotos(imageData, poseIndex, side) {

    if (!roomId) return;

    try {

      setSyncStatus('Uploading photo...');

      const blob = await fetch(imageData).then(response => {
        if (!response.ok) throw new Error('Could not read photo');
        return response.blob();
      });

      const path = `${roomId}/${side}/${poseIndex}.jpg`;

      // Upload image to Storage.

      const { error: uploadError } = await supabase
        .storage
        .from('booth-photos')
        .upload(path, blob, {
          contentType: 'image/jpeg',
          upsert: true
        });

      if (uploadError) throw uploadError;

      // Get public image URL.

      const { data } = supabase
        .storage
        .from('booth-photos')
        .getPublicUrl(path);

      // Save image information in database.

      const { error: dbError } = await supabase
        .from('booth_photos')
        .upsert({
          room_id: roomId,
          side: side,
          pose: poseIndex,
          image_url: `${data.publicUrl}?t=${Date.now()}`
        }, {
          onConflict: 'room_id,side,pose'
        });

      if (dbError) throw dbError;

      setSyncStatus('Photos saved ✓');

    } catch (err) {

      console.error('Photo sync error:', err);

      setSyncStatus('Upload failed');

      setError(
        err.message || 'Could not sync photo. Please try again.'
      );

      throw err;
    }
  }

  // ==========================================
  // TAKE PHOTO
  // ==========================================

  async function takePhoto() {

    if (
      !videoRef.current ||
      countdown !== null ||
      capturingRef.current
    ) return;

    capturingRef.current = true;

    const side = mySide;

    let targetPose = findNextEmptyPose(side, activePose);

    if (targetPose === -1) {

      setError('You have completed all four poses!');
      capturingRef.current = false;
      return;
    }

    setError('');

    try {

      // Countdown.

      for (let n = 3; n >= 1; n--) {

        setCountdown(n);

        await new Promise(resolve =>
          setTimeout(resolve, 700)
        );
      }

      const video = videoRef.current;

      if (
        !video ||
        !video.videoWidth ||
        !video.videoHeight
      ) {
        throw new Error('Camera is not ready.');
      }

      const canvas = document.createElement('canvas');

      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const ctx = canvas.getContext('2d');

      if (!ctx) throw new Error('Could not create photo canvas.');

      // Mirror the selfie camera.

      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);

      ctx.drawImage(
        video,
        0,
        0,
        canvas.width,
        canvas.height
      );

      const photo = canvas.toDataURL('image/jpeg', 0.92);

      // Immediately display photo in local strip.

      updatePose(targetPose, side, photo);

      // Upload to Supabase if a room exists.

      if (roomId) {
        await syncPhotos(photo, targetPose, side);
      }

      // Move to next empty pose.

      setPoses(previous => {

        const updated = previous.map((p, i) =>
          i === targetPose
            ? { ...p, [side]: photo }
            : p
        );

        const next = findNextEmptyPose(
          side,
          (targetPose + 1) % 4,
          updated
        );

        if (next !== -1) {
          setActivePose(next);
        }

        return updated;
      });

    } catch (err) {

      console.error('Capture error:', err);

      setError(
        err.message || 'Could not capture photo.'
      );

    } finally {

      setCountdown(null);
      capturingRef.current = false;

    }
  }

  // ==========================================
  // MANUAL PHOTO UPLOAD
  // ==========================================

  async function upload(index, key, file) {

    if (!file) return;

    if (!file.type.startsWith('image/')) {

      setError('Please choose an image file.');
      return;
    }

    try {

      setError('');

      const reader = new FileReader();

      reader.onload = async () => {

        const image = reader.result;

        updatePose(index, key, image);

        if (roomId) {

          try {
            await syncPhotos(image, index, key);
          } catch {
            // Error already displayed by syncPhotos.
          }
        }
      };

      reader.onerror = () => {
        setError('Could not read selected image.');
      };

      reader.readAsDataURL(file);

    } catch (err) {

      console.error(err);
      setError('Photo upload failed.');

    }
  }

  // ==========================================
  // LOAD AND SYNC ROOM PHOTOS
  // ==========================================

  useEffect(() => {

    if (!roomId) return;

    let mounted = true;

    async function loadPhotos() {

      try {

        const { data, error } = await supabase
          .from('booth_photos')
          .select('*')
          .eq('room_id', roomId);

        if (error) throw error;

        if (!mounted) return;

        setPoses(previous => {

          const updated = previous.map(p => ({ ...p }));

          (data || []).forEach(photo => {

            const index = Number(photo.pose);

            if (
              index >= 0 &&
              index < 4 &&
              ['mine', 'theirs'].includes(photo.side)
            ) {

              updated[index][photo.side] = photo.image_url;

            }
          });

          return updated;
        });

        const completed = new Set(
          (data || [])
            .filter(photo => photo.side === mySide)
            .map(photo => Number(photo.pose))
        );

        const firstEmpty = [0, 1, 2, 3].find(
          index => !completed.has(index)
        );

        if (firstEmpty !== undefined) {
          setActivePose(firstEmpty);
        }

        setSyncStatus('Connected ✓');

      } catch (err) {

        console.error('Loading photos failed:', err);

        if (mounted) {
          setSyncStatus('Sync unavailable');
          setError(err.message || 'Could not load room photos.');
        }
      }
    }

    // Subscribe to changes.

    const channel = supabase
      .channel(`booth-room-${roomId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'booth_photos',
          filter: `room_id=eq.${roomId}`
        },
        payload => {

          if (!mounted || !payload.new?.image_url) return;

          const photo = payload.new;

          const index = Number(photo.pose);

          if (
            index >= 0 &&
            index < 4 &&
            ['mine', 'theirs'].includes(photo.side)
          ) {

            updatePose(
              index,
              photo.side,
              photo.image_url
            );
          }
        }
      )
      .subscribe(status => {

        if (mounted && status === 'SUBSCRIBED') {
          setSyncStatus('Connected ✓');
        }

        if (mounted && status === 'CHANNEL_ERROR') {
          setSyncStatus('Realtime connection failed');
        }
      });

    loadPhotos();

    return () => {

      mounted = false;

      supabase.removeChannel(channel);

    };

  }, [roomId, isFriend]);

  // ==========================================
  // DRAW IMAGE ON CANVAS
  // ==========================================

  function drawImageCover(
    ctx,
    src,
    x,
    y,
    w,
    h,
    filterValue
  ) {

    return new Promise(resolve => {

      const img = new Image();

      img.crossOrigin = 'anonymous';

      img.onload = () => {

        const scale = Math.max(
          w / img.width,
          h / img.height
        );

        const sw = w / scale;
        const sh = h / scale;

        const sx = (img.width - sw) / 2;
        const sy = (img.height - sh) / 2;

        ctx.save();

        ctx.filter = filterCss[filterValue] || 'none';

        ctx.drawImage(
          img,
          sx,
          sy,
          sw,
          sh,
          x,
          y,
          w,
          h
        );

        ctx.restore();

        resolve();
      };

      img.onerror = () => resolve();

      img.src = src;
    });
  }

  // ==========================================
  // DOWNLOAD PHOTO STRIP
  // ==========================================

  async function downloadStrip() {

    if (!allDone) return;

    const canvas = canvasRef.current;

    if (!canvas) return;

    const ctx = canvas.getContext('2d');

    const width = 900;
    const pad = 42;
    const gap = 18;

    const photoW = width - pad * 2;
    const photoH = 410;

    canvas.width = width;

    canvas.height =
      210 +
      4 * photoH +
      3 * gap +
      140;

    ctx.fillStyle = '#fffdf9';

    ctx.fillRect(
      0,
      0,
      canvas.width,
      canvas.height
    );

    ctx.fillStyle = '#24221f';
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px Georgia';

    ctx.fillText(
      'HALFWAY THERE',
      width / 2,
      67
    );

    ctx.font = '18px Arial';
    ctx.fillStyle = '#77716a';

    ctx.fillText(
      `${name} ✦ ${friend}`,
      width / 2,
      112
    );

    for (let i = 0; i < 4; i++) {

      const y = 150 + i * (photoH + gap);

      const half = (photoW - 8) / 2;

      if (poses[i].mine) {

        await drawImageCover(
          ctx,
          poses[i].mine,
          pad,
          y,
          half,
          photoH,
          filter
        );
      }

      if (poses[i].theirs) {

        await drawImageCover(
          ctx,
          poses[i].theirs,
          pad + half + 8,
          y,
          half,
          photoH,
          filter
        );
      }

      ctx.strokeStyle = '#e8e1d8';
      ctx.lineWidth = 2;

      ctx.strokeRect(
        pad,
        y,
        photoW,
        photoH
      );
    }

    ctx.fillStyle = '#77716a';
    ctx.font = 'italic 22px Georgia';

    ctx.fillText(
      caption,
      width / 2,
      canvas.height - 45
    );

    const link = document.createElement('a');

    link.download = 'halfway-there-photo-strip.png';

    link.href = canvas.toDataURL('image/png');

    link.click();
  }

  // ==========================================
  // RESET
  // ==========================================

  function reset() {

    setPoses(emptyPoses());

    setActivePose(0);

    setError('');
  }

  // ==========================================
  // UI
  // ==========================================

  return (
    <main className="page">

      {/* HEADER */}

      <header className="topbar">

        <a className="brand" href="#top">
          halfway<span>there</span><i>✳</i>
        </a>

        <div className="top-note">
          A LITTLE PHOTO DATE, FROM ANYWHERE <span>♡</span>
        </div>

        <button
          className="text-button"
          onClick={() => setMusicOpen(v => !v)}
        >
          ♫ THE SONG
        </button>

      </header>

      {/* HERO */}

      <section className="hero" id="top">

        <div className="side-copy left">

          <span className="star">✳</span>

          <h2>
            4 POSES<br />
            1 SONG<br />
            2 CITIES
          </h2>

          <p>
            one little strip<br />
            to keep forever.
          </p>

        </div>

        {/* PHOTO STRIP */}

        <div className="booth-wrap">

          <div className="booth-top">
            <span>✦ BESTIE PHOTO CLUB ✦</span>
            <span>NO. 025</span>
          </div>

          <div className="strip" id="strip">

            {poses.map((p, i) => (

              <div className="photo-row" key={i}>

                <div className="photo-half">

                  {p.mine ? (

                    <img
                      style={{ filter: filterCss[filter] }}
                      src={p.mine}
                      alt={`Your pose ${i + 1}`}
                    />

                  ) : (

                    <div className="placeholder">
                      <b>{String(i + 1).padStart(2, '0')}</b>
                      <span>YOUR PHOTO</span>
                    </div>

                  )}

                </div>

                <div className="photo-half">

                  {p.theirs ? (

                    <img
                      style={{ filter: filterCss[filter] }}
                      src={p.theirs}
                      alt={`Bestie's pose ${i + 1}`}
                    />

                  ) : (

                    <div className="placeholder waiting">
                      <b>♡</b>
                      <span>BESTIE'S PHOTO</span>
                    </div>

                  )}

                </div>

              </div>

            ))}

            <div className="strip-footer">
              {name} <span>✦</span> {friend}
            </div>

          </div>

          <div className="booth-bottom">
            <span>KEEP THIS CLOSE</span>
            <span>♥ ♥ ♥</span>
          </div>

        </div>

        <div className="side-copy right">

          <span className="heart">♡</span>

          <h2>
            YOUR HALF<br />
            IS WAITING
          </h2>

          <p>
            but did you give<br />
            it a day to get<br />
            in the mail?
          </p>

          <span className="tiny-star">✳</span>

        </div>

      </section>

      {/* CONTROLS */}

      <section className="controls">

        <div className="section-heading">

          <span>01 / MAKE YOUR STRIP</span>

          <h1>
            Four little moments.<br />
            <em>One shared memory.</em>
          </h1>

          <p>
            Take your four photos, then add your bestie's matching moments.
          </p>

        </div>

        {/* CAMERA AND UPLOAD */}

        <div className="work-grid">

          {/* CAMERA PANEL */}

          <div className="panel capture-panel">

            <div className="panel-title">

              <span>
                {isFriend ? "YOUR BESTIE'S SIDE" : 'YOUR SIDE'}
              </span>

              <span className="status">
                ● YOU'RE HERE
              </span>

            </div>

            {cameraOpen ? (

              <div className="camera-box">

                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                />

                <div className="camera-label">

                  {countdown ? (

                    <strong>{countdown}</strong>

                  ) : (

                    `POSE ${activePose + 1} / 4`

                  )}

                </div>

              </div>

            ) : (

              <div className="camera-placeholder">

                <span>◎</span>

                <b>Ready for your close-up?</b>

                <small>
                  Allow camera access to take your four photos.
                </small>

              </div>

            )}

            <div className="button-row">

              {!cameraOpen ? (

                <button
                  className="button dark"
                  onClick={startCamera}
                >
                  OPEN CAMERA ↗
                </button>

              ) : (

                <>
                  <button
                    className="button dark"
                    disabled={countdown !== null}
                    onClick={takePhoto}
                  >
                    {countdown
                      ? 'GET READY…'
                      : `TAKE POSE ${activePose + 1}`}
                  </button>

                  <button
                    className="button light"
                    onClick={stopCamera}
                  >
                    STOP
                  </button>
                </>

              )}

            </div>

            <div className="mini-progress">

              {poses.map((p, i) => (

                <button
                  key={i}
                  className={p[mySide] ? 'done' : ''}
                  onClick={() => setActivePose(i)}
                  title={`Pose ${i + 1}`}
                >
                  {i + 1}
                </button>

              ))}

            </div>

          </div>

          {/* UPLOAD PANEL */}

          <div className="panel upload-panel">

            <div className="panel-title">

              <span>
                {isFriend ? 'YOUR PHOTO UPLOADS' : "YOUR BESTIE'S SIDE"}
              </span>

              <span className="status muted">
                ● TOGETHER, APART
              </span>

            </div>

            <div className="upload-list">

              {poses.map((p, i) => (

                <label className="upload-item" key={i}>

                  <span className="upload-num">
                    0{i + 1}
                  </span>

                  <span className="upload-desc">

                    <b>
                      {p.theirs
                        ? 'Photo added ✓'
                        : `Add bestie's pose ${i + 1}`}
                    </b>

                    <small>
                      {p.theirs
                        ? 'Tap to replace'
                        : 'Choose a photo from your device'}
                    </small>

                  </span>

                  <span className="upload-action">
                    {p.theirs ? '↻' : '+'}
                  </span>

                  <input
                    type="file"
                    accept="image/*"
                    onChange={e => {
                      upload(i, 'theirs', e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />

                </label>

              ))}

            </div>

            <p className="hint">
              Tip: ask your friend to send four portrait photos,
              one for each pose.
            </p>

          </div>

        </div>

        {/* SHARE PANEL */}

        <div className="panel share-panel">

          <span className="eyebrow">
            05 / DISTANCE DOESN'T MATTER
          </span>

          <h2>
            Bring your bestie into the booth.
          </h2>

          <p>
            Create a room link and let your bestie
            complete the other half of your photo strip.
          </p>

          {!roomId && (

            <button
              className="button dark"
              onClick={createRoom}
            >
              CREATE SHAREABLE LINK ↗
            </button>

          )}

          {shareLink && (

            <div className="share-result">

              <p>Your room is ready! Send this to your bestie:</p>

              <input
                value={shareLink}
                readOnly
                onClick={e => e.target.select()}
              />

              <button
                className="button light"
                onClick={copyShareLink}
              >
                COPY LINK
              </button>

            </div>

          )}

          {roomId && !shareLink && (

            <p>
              You're in a shared room. Your photos are syncing.
            </p>

          )}

          <small>
            ROOM STATUS: {syncStatus}
          </small>

        </div>

        {error && (
          <p className="error">{error}</p>
        )}

        {/* CUSTOMIZATION */}

        <div className="customise">

          <div>

            <span className="eyebrow">
              02 / MAKE IT YOURS
            </span>

            <h2>A little personal touch.</h2>

          </div>

          <div className="custom-fields">

            <label>
              Your name

              <input
                value={name}
                onChange={e =>
                  setName(e.target.value.slice(0, 22))
                }
              />
            </label>

            <label>
              Bestie's name

              <input
                value={friend}
                onChange={e =>
                  setFriend(e.target.value.slice(0, 22))
                }
              />
            </label>

            <label className="caption-field">
              Photo strip note

              <input
                value={caption}
                onChange={e =>
                  setCaption(e.target.value.slice(0, 48))
                }
              />
            </label>

          </div>

        </div>

        {/* FILTERS */}

        <div className="filter-area">

          <div className="filter-heading">

            <span className="eyebrow">
              03 / PICK YOUR MOOD
            </span>

            <span>FILTERS</span>

          </div>

          <div className="filter-list">

            {FILTERS.map(f => (

              <button
                key={f.id}
                className={filter === f.id ? 'selected' : ''}
                onClick={() => setFilter(f.id)}
              >

                <span className={`filter-swatch ${f.id}`}>
                  Aa
                </span>

                {f.label}

              </button>

            ))}

          </div>

        </div>

        {/* FINAL STRIP */}

        <div className="finish">

          <div>

            <span className="eyebrow">
              04 / THE KEEPSAKE
            </span>

            <h2>
              {allDone
                ? 'Your little memory is ready.'
                : 'Your strip is coming together.'}
            </h2>

            <p>

              {allDone

                ? 'All eight photos are in. Download your keepsake below.'

                : `${poses.filter(p => p.mine).length}/4 of your photos · ${poses.filter(p => p.theirs).length}/4 of your bestie's photos added.`

              }

            </p>

          </div>

          <div className="finish-actions">

            <button
              className="button dark"
              onClick={downloadStrip}
              disabled={!allDone}
            >
              DOWNLOAD PHOTO STRIP ↓
            </button>

            <button
              className="button light"
              onClick={reset}
            >
              START OVER ↺
            </button>

          </div>

        </div>

      </section>

      {/* FOOTER */}

      <footer>

        <span>MADE WITH A LITTLE ♥</span>

        <span>EVEN WHEN YOU'RE MILES APART.</span>

      </footer>

      {/* MUSIC */}

      {musicOpen && (

        <div className="music-pop">

          <button
            className="close"
            onClick={() => setMusicOpen(false)}
          >
            ×
          </button>

          <span className="eyebrow">
            THE PHOTOBOOTH SOUNDTRACK
          </span>

          <h3>Last Christmas</h3>

          <p>Wham! · your chosen soundtrack</p>

          <a
            href="https://open.spotify.com/search/Last%20Christmas%20Wham"
            target="_blank"
            rel="noreferrer"
          >
            OPEN IN SPOTIFY ↗
          </a>

          <small>
            Music is opened in your music app;
            this project doesn't include or redistribute the song.
          </small>

        </div>

      )}

      <canvas
        ref={canvasRef}
        className="hidden-canvas"
      />

    </main>
  );
}

// ==========================================
// RENDER APP
// ==========================================

createRoot(document.getElementById('root')).render(<App />);
