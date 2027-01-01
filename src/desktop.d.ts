interface Window {
  yiduDesktop?: {
    onClose(save:()=>Promise<void>):()=>void;
  };
}
