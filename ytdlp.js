(() => {
  const form = document.getElementById('urlForm');
  if (!form) return;
  const apiBase = (window.OFFBEAT_YTDLP_API || '').trim().replace(/\/+$/, '');
  if (!apiBase) return;

  const KEY_NAME = 'offbeat-ytdlp-session-key';
  const key = () => {
    let value = sessionStorage.getItem(KEY_NAME);
    if (!value) {
      value = window.prompt('Enter your Offbeat media service key (from Render environment settings):') || '';
      if (value) sessionStorage.setItem(KEY_NAME, value.trim());
    }
    return value.trim();
  };
  const request = async (path, body, secret, signal) => {
    const response = await fetch(apiBase + path, {
      method: 'POST',
      headers: {'Content-Type':'application/json','X-Offbeat-Key':secret},
      body: JSON.stringify(body), cache:'no-store', credentials:'omit', signal
    });
    if (!response.ok) {
      if (response.status === 401) sessionStorage.removeItem(KEY_NAME);
      let message = response.status === 401 ? 'Service key rejected. Submit again and enter the correct key.' : 'Media service request failed (' + response.status + ').';
      try { const data = await response.json(); if (data.detail) message = data.detail; } catch {}
      throw new Error(message);
    }
    return response;
  };
  const openDatabase = () => new Promise((resolve,reject) => {
    const r = indexedDB.open('offbeat-library',1);
    r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);
    r.onupgradeneeded=()=>reject(new Error('Offbeat library is not initialized yet. Reload the app.'));
  });
  const save = async (db, blob, name, type, title, metadata) => {
    const id = crypto.randomUUID();
    const item = {id,name,title:title||name.replace(/\.[^.]+$/,''),type,size:blob.size,added:Date.now(),favorite:false,lastPlayed:0,duration:metadata?.duration||null,thumbnail:metadata?.thumbnail||null,sourceUrl:metadata?.webpage_url||null};
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(['media','blobs'],'readwrite');
      tx.objectStore('media').put(item); tx.objectStore('blobs').put({id,blob});
      tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error);
    });
    return item;
  };
  const receiveBlob = async (response, fileId, report) => {
    let directory=null, handle=null, writer=null, reader=null, closed=false;
    const mime=response.headers.get('content-type')||'application/octet-stream';
    try {
      if (navigator.storage?.getDirectory) {
        const root=await navigator.storage.getDirectory();
        directory=await root.getDirectoryHandle('offbeat-incomplete',{create:true});
        handle=await directory.getFileHandle(fileId,{create:true});
        writer=await handle.createWritable();
      }
    } catch (error) {
      if (writer) try { await writer.abort(); } catch {}
      writer=null; directory=null; handle=null;
      if (error.name==='QuotaExceededError') throw error;
    }
    const chunks=[];
    reader=response.body?.getReader();
    if (!reader) throw new Error('Streaming downloads are unavailable in this browser.');
    let received=0;
    try {
      while (true) {
        const {done,value}=await reader.read();
        if (done) break;
        received+=value.byteLength;
        if (writer) await writer.write(value); else chunks.push(value);
        if (report) report(received);
      }
      if (!received) throw new Error('The media service returned an empty file.');
      if (writer) {
        await writer.close(); closed=true;
        const file=await handle.getFile();
        return {blob:file.slice(0,file.size,mime),cleanup:async()=>{try{await directory.removeEntry(fileId)}catch{}}};
      }
      return {blob:new Blob(chunks,{type:mime}),cleanup:async()=>{chunks.length=0}};
    } catch (error) {
      try { await reader.cancel(); } catch {}
      if (writer&&!closed) try { await writer.abort(); } catch {}
      if (directory) try { await directory.removeEntry(fileId); } catch {}
      throw error;
    }
  };
  const extType = name => {
    const ext=(name.split('.').pop()||'').toLowerCase();
    return ['mp4','webm','mov','mkv','m4v','ogv','avi','mpg','mpeg','ts','mts','m2ts','3gp','3g2','wmv','asf','flv'].includes(ext) ? 'video' : 'audio';
  };
  const safeName = (name, index) => {
    const clean=(name||('media-'+index)).replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').trim();
    return clean || ('media-'+index);
  };
  const jobs = document.getElementById('downloadList');
  const status = document.getElementById('urlStatus');
  const render = (message) => {
    status.textContent = message;
    const section=document.getElementById('downloadJobs');
    section.hidden=false;
    jobs.textContent=message;
  };

  form.addEventListener('submit', async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    let url;
    try { url=new URL(document.getElementById('url').value); }
    catch { status.textContent='Enter a valid link.'; return; }
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password) {
      status.textContent='Enter a valid public HTTP(S) link.'; return;
    }
    if (!document.getElementById('permission').checked) return;
    const secret=key();
    if (!secret) { status.textContent='A service key is required.'; return; }
    const controller=new AbortController();
    const close=document.getElementById('cancelDownload');
    const cancel=()=>controller.abort();
    close.addEventListener('click',cancel,{once:true});
    const customTitle=document.getElementById('urlTitle').value.trim();
    let saved=0;
    render('Inspecting link with yt-dlp…');
    try {
      const infoResponse=await request('/info',{url:url.href},secret,controller.signal);
      const info=await infoResponse.json();
      const entries=Array.isArray(info.items)?info.items:[];
      if (!entries.length) throw new Error('No downloadable media items were found.');
      render('Found '+entries.length+' item(s). Preparing your offline library…');
      const db=await openDatabase();
      for (const entry of entries) {
        if (controller.signal.aborted) throw new DOMException('Canceled','AbortError');
        const title=safeName(customTitle && entries.length===1 ? customTitle : entry.title, entry.index);
        render('Downloading '+(saved+1)+' of '+entries.length+': '+title);
        const response=await request('/download',{
          url:url.href,
          ...(info.type==='playlist'?{playlist_index:entry.index}:{})
        },secret,controller.signal);
        const staged=await receiveBlob(response,crypto.randomUUID(),bytes=>render('Downloading '+(saved+1)+' of '+entries.length+': '+title+' · '+(bytes/1048576).toFixed(1)+' MB'));
        const blob=staged.blob;
        if (!blob.size) { await staged.cleanup(); throw new Error('The media service returned an empty file.'); }
        const disposition=response.headers.get('content-disposition')||'';
        const match=disposition.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
        let filename=match?.[1]||match?.[2]||title;
        try { filename=decodeURIComponent(filename); } catch {}
        filename=safeName(filename,entry.index);
        try { await save(db,blob,filename,extType(filename),title,entry); }
        finally { await staged.cleanup(); }
        saved++;
        render('Saved '+saved+' of '+entries.length+' item(s) offline.');
      }
      db.close();
      render('Complete — '+saved+' item(s) saved to your Offbeat library.');
      status.textContent='Complete — '+saved+' item(s) saved offline.'; form.reset();
      window.dispatchEvent(new CustomEvent('offbeat-library-updated'));
    } catch (error) {
      render(error.name==='AbortError'?'Download canceled.':error.message||'Download failed.');
    } finally {
      close.removeEventListener('click',cancel);
      if (saved>0) setTimeout(()=>window.location.reload(),1200);
    }
  }, true);
})();
