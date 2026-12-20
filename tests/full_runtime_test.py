"""Exercise all three bundled models and WebM in the full engine with no sensors or mock detection."""
import sys
import tempfile

if __name__ == '__main__':
    if '--bundled' not in sys.argv:
        sys.argv.append('--bundled')
    from browser_test import launch, serve, sync_playwright, only_local, press, expect

    errors=[]
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as p:
        server=serve(folder,lambda *args: errors.append('unexpected provider request'))
        try:
            browser=launch(p,'--disable-gpu')
            page=browser.new_page(viewport={'width':1190,'height':850})
            page.add_init_script("""navigator.mediaDevices.getUserMedia = () => {
                window.deviceCall = true;
                throw Error('unexpected device request');
            };""")
            only_local(page,server,errors)
            press(page,'about')
            expect(page.locator('#help .isleLead')).to_contain_text('v0.3.0')
            result=page.evaluate("""async () => {
                const {getModels,scoreAudio} = await import('./sensors.mjs');
                const models=await getModels({face:true,body:true,sound:true});
                const frame=document.createElement('canvas');
                frame.width=640; frame.height=480;
                const ctx=frame.getContext('2d');
                ctx.fillStyle='#14416c'; ctx.fillRect(0,0,640,480);
                ctx.fillStyle='#e6daae'; ctx.fillRect(180,200,230,25);
                const face=models.face.detectForVideo(frame,100);
                const pose=models.pose.detectForVideo(frame,100);
                const audio=scoreAudio(models.audio,new Float32Array(15600));
                return {noDevices:!window.deviceCall,
                    face:face.faceLandmarks.length,pose:pose.landmarks.length,
                    sound:Object.keys(audio).length,
                    video:MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus'),
                    pip:!!documentPictureInPicture.requestWindow};
            }""")
            assert result['noDevices'] and result['face']==result['pose']==0
            assert result['sound']>0 and result['video'] and result['pip']
            assert not errors,errors
            print('PASS CPU inference on generated pixels and silence, WebM, PiP and no external requests',result)
        finally:
            if 'browser' in locals():browser.close()
            server.shutdown()
            server.server_close()
