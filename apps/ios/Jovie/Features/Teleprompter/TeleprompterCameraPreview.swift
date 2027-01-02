import AVFoundation
import SwiftUI

/// Camera preview bridge for the teleprompter overlay. The preview layer is
/// owned by the controller's session; the view only re-points it.
struct TeleprompterCameraPreview: UIViewRepresentable {
  let session: AVCaptureSession

  func makeUIView(context: Context) -> TeleprompterPreviewUIView {
    let view = TeleprompterPreviewUIView()
    view.previewLayer.session = session
    view.previewLayer.videoGravity = .resizeAspectFill
    return view
  }

  func updateUIView(_ uiView: TeleprompterPreviewUIView, context: Context) {
    if uiView.previewLayer.session !== session {
      uiView.previewLayer.session = session
    }
    uiView.applyCurrentOrientation()
  }
}

final class TeleprompterPreviewUIView: UIView {
  override class var layerClass: AnyClass {
    AVCaptureVideoPreviewLayer.self
  }

  var previewLayer: AVCaptureVideoPreviewLayer {
    // Safe: `layerClass` pins the backing layer type.
    layer as! AVCaptureVideoPreviewLayer // swiftlint:disable:this force_cast
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    applyCurrentOrientation()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    applyCurrentOrientation()
  }

  func applyCurrentOrientation() {
    guard let connection = previewLayer.connection else { return }
    TeleprompterCaptureOrientation.apply(
      to: connection,
      orientation: TeleprompterCaptureOrientation.resolvedDeviceOrientation(
        UIDevice.current.orientation
      )
    )
  }
}
