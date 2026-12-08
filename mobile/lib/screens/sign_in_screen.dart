import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../session.dart';

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key, required this.session});
  final Session session;

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _form = GlobalKey<FormState>();
  late final _server = TextEditingController(text: widget.session.savedServer);
  final _username = TextEditingController();
  final _displayName = TextEditingController();
  final _password = TextEditingController();
  final _setupCode = TextEditingController();
  bool _createAccount = false;
  bool _busy = false;
  bool _showPassword = false;
  String? _error;

  @override
  void dispose() {
    for (final controller in [_server, _username, _displayName, _password, _setupCode]) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.session.signIn(
        server: _server.text,
        username: _username.text,
        password: _password.text,
        createAccount: _createAccount,
        displayName: _displayName.text,
        setupCode: _setupCode.text,
      );
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Form(
                key: _form,
                child: AutofillGroup(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Container(
                        width: 64,
                        height: 64,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(20),
                          gradient: const LinearGradient(colors: [Color(0xFFA78BFA), Color(0xFF6366F1), Color(0xFF22D3EE)]),
                        ),
                        child: const Text('S', style: TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w700)),
                      ),
                      const SizedBox(height: 20),
                      Text(_createAccount ? 'Create your account' : 'Welcome back', style: theme.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w700)),
                      const SizedBox(height: 8),
                      Text(
                        'Connect to StudyOS running on your computer. Your schedule, study assistant, friends, and chats all come from there.',
                        style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                      ),
                      const SizedBox(height: 24),
                      TextFormField(
                        controller: _server,
                        keyboardType: TextInputType.url,
                        autocorrect: false,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(
                          labelText: 'Server address',
                          hintText: '192.168.1.25:3000',
                          prefixIcon: Icon(Icons.computer_rounded),
                          helperText: 'Shown in the StudyOS terminal as "Network". Same Wi-Fi, or your Tailscale address.',
                          helperMaxLines: 2,
                        ),
                        validator: (value) {
                          try {
                            normalizeServerUrl(value ?? '');
                            return null;
                          } on ApiException catch (error) {
                            return error.message;
                          }
                        },
                      ),
                      const SizedBox(height: 16),
                      TextFormField(
                        controller: _username,
                        autocorrect: false,
                        textInputAction: TextInputAction.next,
                        autofillHints: [_createAccount ? AutofillHints.newUsername : AutofillHints.username],
                        decoration: const InputDecoration(labelText: 'Username', prefixText: '@', prefixIcon: Icon(Icons.alternate_email_rounded)),
                        validator: (value) {
                          final text = value?.trim() ?? '';
                          if (text.isEmpty) return 'Choose a username.';
                          if (_createAccount && !RegExp(r'^[a-zA-Z0-9_.]{3,24}$').hasMatch(text)) return '3–24 letters, numbers, dots, or underscores.';
                          return null;
                        },
                      ),
                      if (_createAccount) ...[
                        const SizedBox(height: 16),
                        TextFormField(
                          controller: _displayName,
                          textCapitalization: TextCapitalization.words,
                          textInputAction: TextInputAction.next,
                          autofillHints: const [AutofillHints.name],
                          decoration: const InputDecoration(labelText: 'Your name (friends see this)', prefixIcon: Icon(Icons.badge_outlined)),
                        ),
                      ],
                      const SizedBox(height: 16),
                      TextFormField(
                        controller: _password,
                        obscureText: !_showPassword,
                        textInputAction: TextInputAction.done,
                        autofillHints: [_createAccount ? AutofillHints.newPassword : AutofillHints.password],
                        onFieldSubmitted: (_) => _submit(),
                        decoration: InputDecoration(
                          labelText: 'Password',
                          prefixIcon: const Icon(Icons.lock_outline_rounded),
                          suffixIcon: IconButton(
                            tooltip: _showPassword ? 'Hide password' : 'Show password',
                            icon: Icon(_showPassword ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                            onPressed: () => setState(() => _showPassword = !_showPassword),
                          ),
                        ),
                        validator: (value) {
                          if ((value ?? '').isEmpty) return 'Enter your password.';
                          if (_createAccount && value!.length < 8) return 'Use at least 8 characters.';
                          return null;
                        },
                      ),
                      if (_createAccount) ...[
                        const SizedBox(height: 16),
                        TextFormField(
                          controller: _setupCode,
                          autocorrect: false,
                          decoration: const InputDecoration(
                            labelText: 'Setup code (owner only)',
                            prefixIcon: Icon(Icons.key_rounded),
                            helperText: 'Only needed for the first account on a hosted server.',
                          ),
                        ),
                      ],
                      if (_error != null) ...[
                        const SizedBox(height: 16),
                        Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
                      ],
                      const SizedBox(height: 24),
                      FilledButton(
                        onPressed: _busy ? null : _submit,
                        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
                        child: _busy
                            ? const SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
                            : Text(_createAccount ? 'Create account' : 'Sign in'),
                      ),
                      const SizedBox(height: 8),
                      TextButton(
                        onPressed: _busy ? null : () => setState(() {
                          _createAccount = !_createAccount;
                          _error = null;
                        }),
                        child: Text(_createAccount ? 'I already have an account' : 'New here? Create an account'),
                      ),
                      if (_createAccount)
                        Text(
                          'The first account on a StudyOS computer becomes its owner and gets the schedule and study assistant. Friends who join later get chat.',
                          textAlign: TextAlign.center,
                          style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
