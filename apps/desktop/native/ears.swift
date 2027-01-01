// Ghostwand's own ears, all on this Mac: nothing is sent anywhere.
//   ears words <audio> <locale>        words with times (Apple's speech model)
//   ears locales                       languages it can hear
import AVFoundation
import Speech

func out(_ v: Any) { print(String(data: try! JSONSerialization.data(withJSONObject: v), encoding: .utf8)!) }
func fail(_ s: String) -> Never { FileHandle.standardError.write("Error: \(s)\n".data(using: .utf8)!); exit(1) }

@main struct Ears {
  static func main() async {
    let a = CommandLine.arguments
    do {
      switch a.count > 1 ? a[1] : "" {
      case "words": try await words(URL(fileURLWithPath: a[2]), a[3])
      case "locales": out(await SpeechTranscriber.supportedLocales.map { $0.identifier }.sorted())
      default: fail("Unknown command")
      }
    } catch { fail(error.localizedDescription) }
  }

  static func words(_ url: URL, _ want: String) async throws {
    guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: want)) else { fail("This Mac cannot transcribe that language yet") }
    let t = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
    if let r = try await AssetInventory.assetInstallationRequest(supporting: [t]) { try await r.downloadAndInstall() }
    let analyzer = SpeechAnalyzer(modules: [t]), file = try AVAudioFile(forReading: url)
    let read = Task { () -> [[String: Any]] in
      var list: [[String: Any]] = []
      for try await r in t.results { for run in r.text.runs {
        guard let x = run.audioTimeRange else { continue }
        let s = String(r.text[run.range].characters), text = s.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { continue }
        // Punctuation on its own, or the rest of a word, belongs to the word before it.
        if let l = list.last, !s.hasPrefix(" "), let p = l["text"] as? String, !p.isEmpty, (l["end"] as! Double) >= x.start.seconds - 0.02, text.rangeOfCharacter(from: .alphanumerics) == nil { list[list.count - 1]["text"] = p + text; continue }
        list.append(["text": text, "start": (x.start.seconds * 1000).rounded() / 1000, "end": (x.end.seconds * 1000).rounded() / 1000])
      } }
      return list
    }
    if let last = try await analyzer.analyzeSequence(from: file) { try await analyzer.finalizeAndFinish(through: last) } else { await analyzer.cancelAndFinishNow() }
    out(try await read.value)
  }
}
