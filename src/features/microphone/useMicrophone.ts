import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isMicrophoneSupported,
  requestMicrophone,
  stopMicrophone,
  type MicrophoneEnv,
  type MicrophoneResult,
} from '../../audio/microphone.ts';

export type MicrophoneStatus = 'idle' | 'requesting' | 'ended' | MicrophoneResult['status'];

export interface UseMicrophoneOptions {
  /** Asks for the microphone; tests pass a fake. */
  request?: () => Promise<MicrophoneResult>;
  /** Environment for the support check; defaults to the browser's. */
  env?: MicrophoneEnv;
}

export interface MicrophoneState {
  status: MicrophoneStatus;
  stream: MediaStream | undefined;
  errorMessage: string | undefined;
  enable: () => void;
  disable: () => void;
}

/** Microphone on/off state. Holds the live stream and stops it on disable, track end or unmount. */
export function useMicrophone({ request, env }: UseMicrophoneOptions = {}): MicrophoneState {
  const [supported] = useState(() => isMicrophoneSupported(env));
  const [status, setStatus] = useState<MicrophoneStatus>(supported ? 'idle' : 'unsupported');
  const [stream, setStream] = useState<MediaStream>();
  const [errorMessage, setErrorMessage] = useState<string>();
  // Increases on every enable/disable/unmount; a result from an older request is stale.
  const requestIdRef = useRef(0);
  const requestingRef = useRef(false);
  const streamRef = useRef<MediaStream | undefined>(undefined);
  const requestRef = useRef(request);
  const envRef = useRef(env);
  useEffect(() => {
    requestRef.current = request;
    envRef.current = env;
  });

  const enable = useCallback(() => {
    if (requestingRef.current || streamRef.current) return;
    requestingRef.current = true;
    const id = ++requestIdRef.current;
    setStatus('requesting');
    setErrorMessage(undefined);
    const doRequest = requestRef.current ?? (() => requestMicrophone(envRef.current));
    void doRequest().then(
      (result) => handleResult(id, result),
      (err: unknown) => handleResult(id, { status: 'error', message: String(err) }),
    );

    function handleResult(requestId: number, result: MicrophoneResult) {
      if (requestId !== requestIdRef.current) {
        // Disabled or unmounted while waiting: release the mic right away.
        if (result.status === 'on') stopMicrophone(result.stream);
        return;
      }
      requestingRef.current = false;
      if (result.status === 'on') {
        streamRef.current = result.stream;
        setStream(result.stream);
      }
      setErrorMessage(result.status === 'error' ? result.message : undefined);
      setStatus(result.status);
    }
  }, []);

  const disable = useCallback(() => {
    requestIdRef.current++;
    requestingRef.current = false;
    if (streamRef.current) stopMicrophone(streamRef.current);
    streamRef.current = undefined;
    setStream(undefined);
    setErrorMessage(undefined);
    setStatus(supported ? 'idle' : 'unsupported');
  }, [supported]);

  // The audio track ending (device unplugged, permission revoked) turns the mic off.
  useEffect(() => {
    const track = stream?.getAudioTracks()[0];
    if (!stream || !track) return;
    const onEnded = () => {
      if (streamRef.current !== stream) return;
      stopMicrophone(stream);
      streamRef.current = undefined;
      setStream(undefined);
      setStatus('ended');
    };
    track.addEventListener('ended', onEnded);
    return () => track.removeEventListener('ended', onEnded);
  }, [stream]);

  // On unmount: ignore a pending result (it is stopped when it arrives) and stop the stream.
  const release = useCallback(() => {
    requestIdRef.current++;
    requestingRef.current = false;
    if (streamRef.current) stopMicrophone(streamRef.current);
    streamRef.current = undefined;
  }, []);
  useEffect(() => release, [release]);

  return { status, stream, errorMessage, enable, disable };
}
