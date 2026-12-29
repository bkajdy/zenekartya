// Szürkeárnyalat + 3×3 simítás, aztán jsQR. Simítás nélkül félhomályban (zajos kép) a jsQR nem olvas.
(function(g){
  g.readCard=function(px,z,jsQR){
    const N=z*z,a=new Uint16Array(N),o=new Uint8ClampedArray(N*4);
    for(let i=0,p=0;i<N;i++,p+=4) a[i]=(px[p]*77+px[p+1]*151+px[p+2]*28)>>8;
    for(let y=0;y<z;y++) for(let x=0;x<z;x++){
      const i=y*z+x; let s;
      if(y&&x&&y<z-1&&x<z-1) s=(a[i-z-1]+a[i-z]+a[i-z+1]+a[i-1]+a[i]+a[i+1]+a[i+z-1]+a[i+z]+a[i+z+1])/9; else s=a[i];
      const p=i*4; o[p]=o[p+1]=o[p+2]=s; o[p+3]=255;
    }
    const q=jsQR(o,z,z,{inversionAttempts:'dontInvert'}); return q&&q.data?q.data.trim():null;
  };
})(typeof window!=='undefined'?window:globalThis);
