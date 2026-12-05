import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { supabase } from './supabase';

const FILTERS = [
  { id: 'none', label: 'Original' }, { id: 'mono', label: 'B&W' },
  { id: 'vintage', label: 'Vintage' }, { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' }, { id: 'sepia', label: 'Sepia' },
  { id: 'glow', label: 'Soft glow' }, { id: 'film', label: 'Film' }
];
const filterCss = {
  none: 'none', mono: 'grayscale(1) contrast(1.08)', vintage: 'sepia(.35) saturate(.8) contrast(.92)',
  warm: 'sepia(.18) saturate(1.22) hue-rotate(-8deg)', cool: 'saturate(.88) hue-rotate(12deg) brightness(1.03)',
  sepia: 'sepia(.78) contrast(.95)', glow: 'brightness(1.12) saturate(.82)', film: 'contrast(1.12) saturate(.78) sepia(.16)'
};
const emptyPoses = () => Array.from({ length: 4 }, () => ({ mine: null, theirs: null }));


function App() {
  const [poses, setPoses] = useState(emptyPoses);
  const [filter, setFilter] = useState('none');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [activePose, setActivePose] = useState(0);
  const [countdown, setCountdown] = useState(null);
  const [name, setName] = useState('YOUR NAME');
  const [friend, setFriend] = useState('YOUR BESTIE');
  const [caption, setCaption] = useState('A LITTLE CLOSER, EVEN FROM FAR AWAY');
  const [musicOpen, setMusicOpen] = useState(false);
  const [error, setError] = useState('');
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const canvasRef = useRef(null);
  const allDone = poses.every(p => p.mine && p.theirs);

  const params= new URLSearchParams(window.location.search);
  const [roomId, setRoomId ] = useState(params.get('room'));
  const [risFriend,setIsFriend ] = useState(params.get('side') === 'friend');
  const [ shareLink, setShareLink] = useState();
  const [ syncStatus, setSyncStatus ] = useState('Not Connected');

  useEffect(() => () => stopCamera(), []);
  function updatePose(index, key, value) {
    setPoses(old => old.map((p, i) => i === index ? { ...p, [key]: value } : p));
  }

  async function startCamera() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) { setError('Camera access needs HTTPS or localhost.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      streamRef.current = stream; setCameraOpen(true);
      requestAnimationFrame(() => { if (videoRef.current) videoRef.current.srcObject = stream; });
    } catch { setError('Camera permission was blocked. Allow camera access in your browser settings.'); }
  }

  async function createRoom() {
    try{
      const id= crypto.randomUUID();

      const link = `${window.location.origin} ${window.location.pathname}`+ `?room=${id}&side=friend`;

      setRoomId(id);
      setShareLink(link);
      setSyncStatus('Room Created');

      await
    navigator.clipboard.writeText(link);
    }

    catch(err){
      setError('could not create room Retry Later')
    }
  }
  function stopCamera() {
    streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; setCameraOpen(false);
  }
  async function takePhoto() {
    if (!videoRef.current || countdown !== null) return;
    for (let n = 3; n >= 1; n--) { setCountdown(n); await new Promise(r => setTimeout(r, 700)); }
    setCountdown(null);
    const video = videoRef.current, canvas = document.createElement('canvas');
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d'); ctx.translate(canvas.width, 0); ctx.scale(-1, 1); ctx.drawImage(video, 0, 0);
    const photo= canvas.toDataURL('image/jpeg', 0.92);
    const side= isFriend ? 'theirs':'mine';
    updatePose(activePose, side , photo);
    if(roomId){
      await syncPhoto(photo, activePose, side)
    }
    const next = poses.findIndex((p, i) => i > activePose && !p[side]);
    if (next !== -1) setActivePose(next);
  }
  function upload(index, key, file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Please choose an image file.'); return; }
    const reader = new FileReader(); reader.onload = () => updatePose(index, key, reader.result); reader.readAsDataURL(file);
  }
  function drawImageCover(ctx, src, x, y, w, h, filterValue) {
    const img = new Image(); img.src = src;
    return new Promise(resolve => { img.onload = () => {
      const scale = Math.max(w / img.width, h / img.height), sw = w / scale, sh = h / scale;
      const sx = (img.width - sw) / 2, sy = (img.height - sh) / 2;
      ctx.save(); ctx.filter = filterCss[filterValue] || 'none'; ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h); ctx.restore(); resolve();
    }; img.onerror = resolve; });
  }

  async function syncPhotos(imageData,poseIndex, side) {
    if(!roomId) return;

    try {
      setSyncStatus('Uploading Photo..');
      const blob = await
      fetch(imageData).then(r => r.blob());

      const path= `${roomId}/${side}/${poseIndex}.jpg`;

      const{error: uploadError}= await supabase.storage.from('booth-photos').upload(path, blob,{
        contentType : 'image/jpeg',
        upsert: true
      });

      if (uploadError) throw uploadError;

      const{data}= supabase.storage.from('booth-photos').getPublicUrl(path);

      const{error :dbEror} =await supabase
      .from('booth_photos')
      .upsert({
        room_id:roomId,
        side,
        pose:poseIndex,
        image_url: `${data.publicUrl}?t=${Date.now()}`
      },{
onConflict: 'room_id, side, pose'
      }
    );
    if(dbEror) throw dbError;
    setSyncStatus('Photos Saved');
    } catch (err) {
      console.error(err);
      setSyncStatus('Upload Failed');
      setError('Could not sync. Try again');
    }
  }
  async function downloadStrip() {
    const c = canvasRef.current, ctx = c.getContext('2d');
    const width = 900, pad = 42, gap = 18, photoW = width - pad * 2, photoH = 410;
    c.width = width; c.height = 210 + 4 * photoH + 3 * gap + 140;
    ctx.fillStyle = '#fffdf9'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#24221f'; ctx.textAlign = 'center'; ctx.font = 'bold 34px Georgia'; ctx.fillText('HALFWAY THERE', width/2, 67);
    ctx.font = '18px Arial'; ctx.fillStyle = '#77716a'; ctx.fillText(`${name}  ✦  ${friend}`, width/2, 112);
    for (let i = 0; i < 4; i++) {
      const y = 150 + i * (photoH + gap), half = (photoW - 8) / 2;
      if (poses[i].mine) await drawImageCover(ctx, poses[i].mine, pad, y, half, photoH, filter);
      if (poses[i].theirs) await drawImageCover(ctx, poses[i].theirs, pad + half + 8, y, half, photoH, filter);
      ctx.strokeStyle = '#e8e1d8'; ctx.lineWidth = 2; ctx.strokeRect(pad, y, photoW, photoH);
    }
    ctx.fillStyle = '#77716a'; ctx.font = 'italic 22px Georgia'; ctx.fillText(caption, width/2, c.height - 45);
    const link = document.createElement('a'); link.download = 'halfway-there-photo-strip.png'; link.href = c.toDataURL('image/png'); link.click();
  }
  function reset() { setPoses(emptyPoses()); setActivePose(0); setError(''); }

    useEffect(()=>{
    if(!roomId) return;

    let mounted = true;
    async function loadPhotos() {
      const{data, error} = await supabase
      .from('booth-photos')
      .select('*')
      .eq('room_id', roomId);
      if (error){
        console.error(error);
        if (!mounted)setSyncStatus('Sync unavailable');
        return;
    }
    if (!mounted)return;

    data.forEach(photo =>{
        updatePose(photo.pose,photo.side, photo.image_url);
    });
    setSyncStatus('connected')
    }
    loadPhotos();
    const channel = supabase.channel(`booth-room-${roomId}`).on('postgres-changes',
      {
        event:"*",
        schema:'public',
        table:'booth_photos',
        filter:`room_id=eq.${roomId}`
      },
      payload=>{
        if(payload.new?.image_url){
          const photo= payload.new;

          updatePose(
            photo.pose,
            photo.side,
            photo.image_url
          );
        }
      }
    )
    .subscribe(status=> {
      if(mounted && status=== 'SUBSCRIBED'){
        setSyncStatus('Connected');
      }
    });
    return () =>{
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, [roomId]);

  return <main className="page">
    <header className="topbar"><a className="brand" href="#top">halfway<span>there</span><i>✳</i></a><div className="top-note">A LITTLE PHOTO DATE, FROM ANYWHERE <span>♡</span></div><button className="text-button" onClick={() => setMusicOpen(v => !v)}>♫ THE SONG</button></header>
    <section className="hero" id="top">
      <div className="side-copy left"><span className="star">✳</span><h2>4 POSES<br/>1 SONG<br/>2 CITIES</h2><p>one little strip<br/>to keep forever.</p></div>
      <div className="booth-wrap"><div className="booth-top"><span>✦ BESTIE PHOTO CLUB ✦</span><span>NO. 025</span></div><div className="strip" id="strip">
        {poses.map((p, i) => <div className="photo-row" key={i}>
          <div className="photo-half">{p.mine ? <img style={{filter:filterCss[filter]}} src={p.mine}/> : <div className="placeholder"><b>{String(i+1).padStart(2,'0')}</b><span>YOUR PHOTO</span></div>}</div>
          <div className="photo-half">{p.theirs ? <img style={{filter:filterCss[filter]}} src={p.theirs}/> : <div className="placeholder waiting"><b>♡</b><span>BESTIE'S PHOTO</span></div>}</div>
        </div>)}
        <div className="strip-footer">{name} <span>✦</span> {friend}</div>
      </div><div className="booth-bottom"><span>KEEP THIS CLOSE</span><span>♥ ♥ ♥</span></div></div>
      <div className="side-copy right"><span className="heart">♡</span><h2>YOUR HALF<br/>IS WAITING</h2><p>but did you give<br/>it a day to get<br/>in the mail?</p><span className="tiny-star">✳</span></div>
    </section>
    <section className="controls">
      <div className="section-heading"><span>01 / MAKE YOUR STRIP</span><h1>Four little moments.<br/><em>One shared memory.</em></h1><p>Take your four photos, then add your bestie's matching moments.</p></div>
      <div className="work-grid">
        <div className="panel capture-panel"><div className="panel-title"><span>YOUR SIDE</span><span className="status">● YOU'RE HERE</span></div>
          {cameraOpen ? <div className="camera-box"><video ref={videoRef} autoPlay playsInline muted/><div className="camera-label">{countdown ? <strong>{countdown}</strong> : `POSE ${activePose+1} / 4`}</div></div> : <div className="camera-placeholder"><span>◎</span><b>Ready for your close-up?</b><small>Allow camera access to take your four photos.</small></div>}
          <div className="button-row">{!cameraOpen ? <button className="button dark" onClick={startCamera}>OPEN CAMERA ↗</button> : <><button className="button dark" disabled={countdown!==null} onClick={takePhoto}>{countdown ? 'GET READY…' : `TAKE POSE ${activePose+1}`}</button><button className="button light" onClick={stopCamera}>STOP</button></>}</div>
          <div className="mini-progress">{poses.map((p,i)=><button key={i} className={p.mine?'done':''} onClick={()=>setActivePose(i)} title={`Pose ${i+1}`}>{i+1}</button>)}</div>
        </div>
        <div className="panel upload-panel"><div className="panel-title"><span>YOUR BESTIE'S SIDE</span><span className="status muted">● TOGETHER, APART</span></div><div className="upload-list">{poses.map((p,i)=><label className="upload-item" key={i}><span className="upload-num">0{i+1}</span><span className="upload-desc"><b>{p.theirs ? 'Photo added ✓' : `Add bestie's pose ${i+1}`}</b><small>{p.theirs ? 'Tap to replace' : 'Choose a photo from your device'}</small></span><span className="upload-action">{p.theirs ? '↻' : '+'}</span><input type="file" accept="image/*" onChange={e=>upload(i,'theirs',e.target.files?.[0])}/></label>)}</div><p className="hint">Tip: ask your friend to send four portrait photos, one for each pose.</p></div>
      </div>
      <div className="panel share-panel">
      <span className="eyebrow">05 / DISTANCE DOESN'T MATTER</span>
        <h2>Bring your bestie into the booth .</h2>
        <p>
        Create a private room link and let your bestie
        complete the other half of your photo strip.
        </p>

        <button
        className="button dark"
        onClick={createRoom}

        JENN

        >

        CREATE SHAREABLE LINK
        </button>

          {shareLink && (
          <div className="share-result">
          <p>Your room is ready! Send this to your bestie :</p>
          <input
          value={shareLink}
          readOnly
          onClick={e => e.target.select()}/>

        <button
        className="button light"
        onClick={() => navigator.clipboard.writeText(shareLink)}>
        COPY LINK
        </button>
        </div>
        )}
        <small>ROOM STATUS: {syncStatus}</small>
        </div>
      {error && <p className="error">{error}</p>}
      <div className="customise"><div><span className="eyebrow">02 / MAKE IT YOURS</span><h2>A little personal touch.</h2></div><div className="custom-fields"><label>Your name<input value={name} onChange={e=>setName(e.target.value.slice(0,22))}/></label><label>Bestie's name<input value={friend} onChange={e=>setFriend(e.target.value.slice(0,22))}/></label><label className="caption-field">Photo strip note<input value={caption} onChange={e=>setCaption(e.target.value.slice(0,48))}/></label></div></div>
      <div className="filter-area"><div className="filter-heading"><span className="eyebrow">03 / PICK YOUR MOOD</span><span>FILTERS</span></div><div className="filter-list">{FILTERS.map(f=><button key={f.id} className={filter===f.id?'selected':''} onClick={()=>setFilter(f.id)}><span className={`filter-swatch ${f.id}`}>Aa</span>{f.label}</button>)}</div></div>
      <div className="finish"><div><span className="eyebrow">04 / THE KEEPSAKE</span><h2>{allDone ? 'Your little memory is ready.' : 'Your strip is coming together.'}</h2><p>{allDone ? 'All eight photos are in. Download your keepsake below.' : `${poses.filter(p=>p.mine).length}/4 of your photos · ${poses.filter(p=>p.theirs).length}/4 of your bestie's photos added.`}</p></div><div className="finish-actions"><button className="button dark" onClick={downloadStrip} disabled={!allDone}>DOWNLOAD PHOTO STRIP ↓</button><button className="button light" onClick={reset}>START OVER ↺</button></div></div>
    </section>
    <footer><span>MADE WITH A LITTLE ♥</span><span>EVEN WHEN YOU'RE MILES APART.</span></footer>
    {musicOpen && <div className="music-pop"><button className="close" onClick={()=>setMusicOpen(false)}>×</button><span className="eyebrow">THE PHOTOBOOTH SOUNDTRACK</span><h3>Last Christmas</h3><p>Wham! · your chosen soundtrack</p><a href="https://open.spotify.com/search/Last%20Christmas%20Wham" target="_blank" rel="noreferrer">OPEN IN SPOTIFY ↗</a><small>Music is opened in your music app; this project doesn't include or redistribute the song.</small></div>}
    <canvas ref={canvasRef} className="hidden-canvas"/>
  </main>;
}

createRoot(document.getElementById('root')).render(<App/>);
