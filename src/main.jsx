
import React, { useEffect, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { supabase } from './supabase';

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
function App() {
  const params = new URLSearchParams(window.location.search);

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

  const [roomId, setRoomId] = useState(params.get('room'));
  const [isFriend, setIsFriend] = useState(
    params.get('side') === 'friend'
  );

  const [shareLink, setShareLink] = useState('');
  const [syncStatus, setSyncStatus] = useState(
    params.get('room') ? 'Connecting...' : 'Not connected'
  );

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const canvasRef = useRef(null);

  const mySide = isFriend ? 'theirs' : 'mine';

  const allDone = poses.every(
    (p) => p.mine && p.theirs
  );

    // Music player
  const songRef = useRef(null);

  const playSong = async (e) => {
    e.preventDefault();

    const song = songRef.current;

    if (!song) return;

    try {
      song.pause();
      song.currentTime = 36;

      await song.play();
    } catch (error) {
      console.error('Music playback failed:', error);
    }
  };

  // Update a particular photo in the strip.
  function updatePose(index, side, value) {
    setPoses((previous) =>
      previous.map((p, i) =>
        i === index ? { ...p, [side]: value } : p
      )
    );
  }

  // Restore photos and listen for photos from the other device.
  useEffect(() => {
    if (!roomId) return;

    let mounted = true;

    async function loadPhotos() {
      setSyncStatus('Loading photos...');

      const { data, error: dbError } = await supabase
        .from('booth_photos')
        .select('room_id, side, pose, image_url')
        .eq('room_id', roomId);

      if (dbError) {
        console.error('Loading photos:', dbError);
        if (mounted) {
          setSyncStatus('Loading failed');
          setError(dbError.message);
        }
        return;
      }

      if (!mounted) return;

      const updated = emptyPoses();

      (data || []).forEach((photo) => {
        const index = Number(photo.pose);

        if (
          index >= 0 &&
          index < 4 &&
          (photo.side === 'mine' || photo.side === 'theirs')
        ) {
          updated[index][photo.side] = photo.image_url;
        }
      });

      setPoses(updated);

      const completed = new Set(
        (data || [])
          .filter((photo) => photo.side === mySide)
          .map((photo) => Number(photo.pose))
      );

      const firstEmpty = [0, 1, 2, 3].find(
        (i) => !completed.has(i)
      );

      if (firstEmpty !== undefined) {
        setActivePose(firstEmpty);
      }

      setSyncStatus('Connected ✓');
    }

    loadPhotos();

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
        (payload) => {
          if (!mounted) return;

          const photo = payload.new;

          if (
            photo?.image_url &&
            (photo.side === 'mine' || photo.side === 'theirs')
          ) {
            updatePose(
              Number(photo.pose),
              photo.side,
              photo.image_url
            );
          }
        }
      )
      .subscribe((status) => {
        if (!mounted) return;

        if (status === 'SUBSCRIBED') {
          setSyncStatus('Connected ✓');
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT'
        ) {
          setSyncStatus('Live sync unavailable');
        }
      });

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, [roomId, mySide]);

  // Keep the camera stream attached to the video element.
  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(console.error);
    }
  }, [cameraOpen]);

  // Stop camera when leaving the page.
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function createRoom() {
    try {
      setError('');

      const id = crypto.randomUUID();

      const baseUrl =
        window.location.origin + window.location.pathname;

      const link = `${baseUrl}?room=${id}&side=friend`;

      setRoomId(id);
      setIsFriend(false);
      setShareLink(link);

      // Keep the creator on the mine side after refreshing.
      window.history.replaceState(
        {},
        '',
        `${baseUrl}?room=${id}&side=host`
      );

      setSyncStatus('Room created ✓');

      try {
        await navigator.clipboard.writeText(link);
      } catch {
        // The link remains visible for manual copying.
      }
    } catch (err) {
      console.error(err);
      setError('Could not create room. Please try again.');
    }
  }

  async function startCamera() {
    setError('');

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera requires HTTPS or localhost.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false
      });

      streamRef.current = stream;
      setCameraOpen(true);
    } catch (err) {
      console.error(err);
      setError(
        'Camera permission was blocked. Check your browser camera settings.'
      );
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
  }

  // Upload image to Supabase Storage and save its URL in the database.
  async function syncPhotos(imageData, poseIndex, side) {
    if (!roomId) return;

    setSyncStatus('Uploading photo...');

    try {
      const response = await fetch(imageData);
      const blob = await response.blob();

      const path = `${roomId}/${side}/${poseIndex}.jpg`;

      const { error: storageError } = await supabase.storage
        .from('booth-photos')
        .upload(path, blob, {
          contentType: 'image/jpeg',
          upsert: true
        });

      if (storageError) throw storageError;

      const { data: publicData } = supabase.storage
        .from('booth-photos')
        .getPublicUrl(path);

      const imageUrl =
        `${publicData.publicUrl}?v=${Date.now()}`;

      const { error: dbError } = await supabase
        .from('booth_photos')
        .upsert(
          {
            room_id: roomId,
            side,
            pose: poseIndex,
            image_url: imageUrl
          },
          {
            onConflict: 'room_id,side,pose'
          }
        );

      if (dbError) throw dbError;

      setSyncStatus('Photos saved ✓');
      return imageUrl;
    } catch (err) {
      console.error('Photo sync failed:', err);

      setSyncStatus('Upload failed');
      setError(
        `Photo sync failed: ${err.message || 'Please try again.'}`
      );

      throw err;
    }
  }

  async function takePhoto() {
    if (!videoRef.current || countdown !== null) return;

    const side = mySide;

    const targetPose = poses.findIndex((p) => !p[side]);

    if (targetPose === -1) {
      setError('You have completed all four photos!');
      return;
    }

    setError('');

    try {
      for (let n = 3; n >= 1; n--) {
        setCountdown(n);
        await new Promise((resolve) => setTimeout(resolve, 700));
      }

      const video = videoRef.current;

      if (!video || !video.videoWidth || !video.videoHeight) {
        throw new Error('Camera is not ready.');
      }

      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const ctx = canvas.getContext('2d');

      // Mirror the selfie.
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0);

      const photo = canvas.toDataURL('image/jpeg', 0.92);

      // Display immediately.
      updatePose(targetPose, side, photo);

      if (roomId) {
        const savedUrl = await syncPhotos(photo, targetPose, side);

        if (savedUrl) {
          updatePose(targetPose, side, savedUrl);
        }
      }

      const nextPose = poses.findIndex(
        (p, i) => i > targetPose && !p[side]
      );

      if (nextPose !== -1) {
        setActivePose(nextPose);
      } else {
        setActivePose(targetPose);
      }
    } catch (err) {
      console.error(err);
      setError(err.message || 'Could not capture photo.');
    } finally {
      setCountdown(null);
    }
  }

  // Upload a photo selected from the device.
  async function upload(index, side, file) {
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file.');
      return;
    }

    setError('');

    try {
      const reader = new FileReader();

      const imageData = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(
          new Error('Could not read this image.')
        );
        reader.readAsDataURL(file);
      });

      updatePose(index, side, imageData);

      if (roomId) {
        const savedUrl = await syncPhotos(imageData, index, side);

        if (savedUrl) {
          updatePose(index, side, savedUrl);
        }
      }
    } catch (err) {
      console.error(err);
      setError(err.message || 'Could not upload photo.');
    }
  }

  function drawImageCover(ctx, src, x, y, w, h, filterValue) {
    return new Promise((resolve) => {
      const img = new Image();

      img.crossOrigin = 'anonymous';

      img.onload = () => {
        const scale = Math.max(w / img.width, h / img.height);
        const sw = w / scale;
        const sh = h / scale;
        const sx = (img.width - sw) / 2;
        const sy = (img.height - sh) / 2;

        ctx.save();
        ctx.filter = filterCss[filterValue] || 'none';
        ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
        ctx.restore();

        resolve();
      };

      img.onerror = () => {
        resolve();
      };

      img.src = src;
    });
  }

  async function downloadStrip() {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');

    const width = 900;
    const pad = 42;
    const gap = 18;
    const photoW = width - pad * 2;
    const photoH = 410;
    const half = (photoW - 8) / 2;

    canvas.width = width;
    canvas.height = 210 + 4 * photoH + 3 * gap + 140;

    ctx.fillStyle = '#fffdf9';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#24221f';
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px Georgia';
    ctx.fillText('HALFWAY THERE', width / 2, 67);

    ctx.font = '18px Arial';
    ctx.fillStyle = '#77716a';
    ctx.fillText(`${name} ✦ ${friend}`, width / 2, 112);

    for (let i = 0; i < 4; i++) {
      const y = 150 + i * (photoH + gap);

      if (poses[i].mine) {
        await drawImageCover(
          ctx, poses[i].mine, pad, y, half, photoH, filter
        );
      }

      if (poses[i].theirs) {
        await drawImageCover(
          ctx, poses[i].theirs, pad + half + 8, y, half, photoH, filter
        );
      }

      ctx.strokeStyle = '#e8e1d8';
      ctx.lineWidth = 2;
      ctx.strokeRect(pad, y, photoW, photoH);
    }

    ctx.fillStyle = '#77716a';
    ctx.font = 'italic 22px Georgia';
    ctx.fillText(caption, width / 2, canvas.height - 45);

    const link = document.createElement('a');
    link.download = 'halfway-there-photo-strip.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
  }

  function reset() {
    if (
      !window.confirm(
        'This clears the photos from this screen. Continue?'
      )
    ) return;

    setPoses(emptyPoses());
    setActivePose(0);
    setError('');
  }

  return (
    <main className="page">

      <header className="topbar">
        <a className="brand" href="#top">
          halfway<span>there</span><i>✳</i>
        </a>

        <div className="top-note">
          A LITTLE PHOTO DATE, FROM ANYWHERE <span>♡</span>
        </div>

        <button
          className="text-button"
          onClick={() => setMusicOpen((v) => !v)}
        >
          ♫ THE SONG
        </button>
      </header>

      <section className="hero" id="top">

        <div className="side-copy left">
          <span className="star">✳</span>
          <h2>4 POSES<br />1 SONG<br />2 CITIES</h2>
          <p>one little strip<br />to keep forever.</p>
        </div>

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
          <h2>YOUR HALF<br />IS WAITING</h2>
          <p>but did you give<br />it a day to get<br />in the mail?</p>
          <span className="tiny-star">✳</span>
        </div>

      </section>

      <section className="controls">

        <div className="section-heading">
          <span>01 / MAKE YOUR STRIP</span>
          <h1>Four little moments.<br /><em>One shared memory.</em></h1>
          <p>Take your four photos, then add your bestie's matching moments.</p>
        </div>

        <div className="work-grid">

          <div className="panel capture-panel">

            <div className="panel-title">
              <span>{isFriend ? "BESTIE'S SIDE" : 'YOUR SIDE'}</span>
              <span className="status">● YOU'RE HERE</span>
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
                  {countdown
                    ? <strong>{countdown}</strong>
                    : `POSE ${activePose + 1} / 4`}
                </div>
              </div>
            ) : (
              <div className="camera-placeholder">
                <span>◎</span>
                <b>Ready for your close-up?</b>
                <small>Allow camera access to take your four photos.</small>
              </div>
            )}

            <div className="button-row">
              {!cameraOpen ? (
                <button className="button dark" onClick={startCamera}>
                  OPEN CAMERA ↗
                </button>
              ) : (
                <>
                  <button
                    className="button dark"
                    disabled={countdown !== null}
                    onClick={takePhoto}
                  >
                    {countdown ? 'GET READY…' : `TAKE POSE ${activePose + 1}`}
                  </button>

                  <button className="button light" onClick={stopCamera}>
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

          <div className="panel upload-panel">

            <div className="panel-title">
              <span>
                {isFriend ? 'YOUR PHOTOS' : "BESTIE'S PHOTOS"}
              </span>
              <span className="status muted">● TOGETHER, APART</span>
            </div>

            <div className="upload-list">
              {poses.map((p, i) => {
                const uploadSide = isFriend ? 'theirs' : 'mine';
                const currentPhoto = p[uploadSide];

                return (
                  <label className="upload-item" key={i}>
                    <span className="upload-num">0{i + 1}</span>

                    <span className="upload-desc">
                      <b>
                        {currentPhoto
                          ? 'Photo added ✓'
                          : `Add ${isFriend ? 'your' : "bestie's"} pose ${i + 1}`}
                      </b>
                      <small>
                        {currentPhoto
                          ? 'Tap to replace'
                          : 'Choose a photo from your device'}
                      </small>
                    </span>

                    <span className="upload-action">
                      {currentPhoto ? '↻' : '+'}
                    </span>

                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        upload(
                          i,
                          uploadSide,
                          e.target.files?.[0]
                        );
                        e.target.value = '';
                      }}
                    />
                  </label>
                );
              })}
            </div>

            <p className="hint">
              Tip: send four portrait photos, one for each pose.
            </p>

          </div>

        </div>

        <div className="panel share-panel">
          <span className="eyebrow">05 / DISTANCE DOESN'T MATTER</span>

          <h2>Bring your bestie into the booth.</h2>

          <p>
            Create a room link and let your bestie complete
            the other half of your photo strip.
          </p>

          {!roomId && (
            <button className="button dark" onClick={createRoom}>
              CREATE SHAREABLE LINK ↗
            </button>
          )}

          {shareLink && (
            <div className="share-result">
              <p>Your room is ready! Send this to your bestie:</p>

              <input
                value={shareLink}
                readOnly
                onClick={(e) => e.target.select()}
              />

              <button
                className="button light"
                onClick={() => navigator.clipboard.writeText(shareLink)}
              >
                COPY LINK
              </button>
            </div>
          )}

          {roomId && (
            <p>
              You're in a shared room. Your photos are syncing.
            </p>
          )}

          <small>ROOM STATUS: {syncStatus}</small>
        </div>

        {error && <p className="error">{error}</p>}

        <div className="customise">
          <div>
            <span className="eyebrow">02 / MAKE IT YOURS</span>
            <h2>A little personal touch.</h2>
          </div>

          <div className="custom-fields">
            <label>
              Your name
              <input
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 22))}
              />
            </label>

            <label>
              Bestie's name
              <input
                value={friend}
                onChange={(e) => setFriend(e.target.value.slice(0, 22))}
              />
            </label>

            <label className="caption-field">
              Photo strip note
              <input
                value={caption}
                onChange={(e) => setCaption(e.target.value.slice(0, 48))}
              />
            </label>
          </div>
        </div>

        <div className="filter-area">
          <div className="filter-heading">
            <span className="eyebrow">03 / PICK YOUR MOOD</span>
            <span>FILTERS</span>
          </div>

          <div className="filter-list">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                className={filter === f.id ? 'selected' : ''}
                onClick={() => setFilter(f.id)}
              >
                <span className={`filter-swatch ${f.id}`}>Aa</span>
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="finish">
          <div>
            <span className="eyebrow">04 / THE KEEPSAKE</span>

            <h2>
              {allDone
                ? 'Your little memory is ready.'
                : 'Your strip is coming together.'}
            </h2>

            <p>
              {poses.filter((p) => p.mine).length}/4 of your photos
              {' · '}
              {poses.filter((p) => p.theirs).length}/4 of your bestie's photos added.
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

            <button className="button light" onClick={reset}>
              CLEAR THIS SCREEN ↺
            </button>
          </div>
        </div>

      </section>

      <footer>
        <span>MADE WITH A LITTLE ♥</span>
        <span>EVEN WHEN YOU'RE MILES APART.</span>
      </footer>

       <audio
  ref={songRef}
  src="/music/bestie-song.mp3"
  preload="auto"
  onTimeUpdate={(e) => {
    const audio = e.currentTarget;

    // Loop only the selected section: 00:36–00:52
    if (audio.currentTime >= 52) {
      audio.currentTime = 36;
      audio.play();
    }
  }}
/>
      {musicOpen && (
  <div className="music-pop">
    <button className="close" onClick={() => setMusicOpen(false)}>
      ×
    </button>

    <span className="eyebrow">THE PHOTOBOOTH SOUNDTRACK</span>
    <h3>Last Christmas</h3>
    <p>Wham! · your chosen soundtrack</p>

    <a href="#play-song" onClick={playSong}>
      ♫ PLAY OUR SONG
    </a>
  </div>
)}

      <canvas ref={canvasRef} className="hidden-canvas" />

    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
