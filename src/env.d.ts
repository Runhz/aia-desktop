/// <reference types="vite/client" />
import type {aiaApi,aiaPillApi,aiaCaptureApi,aiaOrb} from './bridge'
declare global {interface Window{aia:typeof aiaApi;aiaPill:typeof aiaPillApi;aiaCapture:typeof aiaCaptureApi;aiaOrb:typeof aiaOrb}}
