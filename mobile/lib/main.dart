import 'package:material_ui/material_ui.dart';

import 'screens/home_shell.dart';
import 'screens/sign_in_screen.dart';
import 'session.dart';

void main() {
  final session = Session(store: const SecureStore())..restore();
  runApp(StudyOSApp(session: session));
}

const brandColor = Color(0xFF8B5CF6);

ThemeData _theme(Brightness brightness) {
  final scheme = ColorScheme.fromSeed(seedColor: brandColor, brightness: brightness);
  return ThemeData(
    colorScheme: scheme,
    useMaterial3: true,
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
    ),
    cardTheme: CardThemeData(elevation: 0, color: scheme.surfaceContainerLow, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))),
  );
}

class StudyOSApp extends StatelessWidget {
  const StudyOSApp({super.key, required this.session});

  final Session session;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'StudyOS',
      debugShowCheckedModeBanner: false,
      theme: _theme(Brightness.light),
      darkTheme: _theme(Brightness.dark),
      home: ListenableBuilder(
        listenable: session,
        builder: (context, _) => switch (session.status) {
          SessionStatus.loading => const Scaffold(body: Center(child: CircularProgressIndicator())),
          SessionStatus.signedOut => SignInScreen(session: session),
          SessionStatus.signedIn => HomeShell(session: session),
        },
      ),
    );
  }
}
