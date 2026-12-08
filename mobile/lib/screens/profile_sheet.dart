import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../session.dart';
import '../widgets/common.dart';

Future<void> showProfileSheet(BuildContext context, Session session) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (context) => _ProfileSheet(session: session),
  );
}

class _ProfileSheet extends StatefulWidget {
  const _ProfileSheet({required this.session});
  final Session session;

  @override
  State<_ProfileSheet> createState() => _ProfileSheetState();
}

class _ProfileSheetState extends State<_ProfileSheet> {
  late final _name = TextEditingController(text: widget.session.user?.displayName ?? '');
  bool _saving = false;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final user = await widget.session.api!.updateDisplayName(_name.text);
      widget.session.updateUser(user);
      if (mounted) Navigator.of(context).pop();
    } on ApiException catch (error) {
      if (mounted) showMessage(context, error.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = widget.session.user;
    final theme = Theme.of(context);
    return Padding(
      padding: EdgeInsets.fromLTRB(24, 0, 24, 24 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (user != null) ...[
            Center(child: UserAvatar(user, radius: 36)),
            const SizedBox(height: 12),
            Center(child: Text(user.displayName, style: theme.textTheme.titleLarge)),
            Center(
              child: TextButton.icon(
                onPressed: () {
                  Clipboard.setData(ClipboardData(text: user.username));
                  showMessage(context, 'Username copied. Send it to friends so they can add you.');
                },
                icon: const Icon(Icons.copy_rounded, size: 16),
                label: Text('@${user.username}'),
              ),
            ),
            const SizedBox(height: 12),
            TextField(controller: _name, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Display name')),
            const SizedBox(height: 12),
            FilledButton.tonal(onPressed: _saving ? null : _save, child: const Text('Save name')),
          ],
          const SizedBox(height: 16),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.computer_rounded),
            title: const Text('Connected to'),
            subtitle: Text(widget.session.savedServer),
            trailing: user?.isOwner == true ? const Chip(label: Text('Owner')) : null,
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: () {
              Navigator.of(context).pop();
              widget.session.signOut();
            },
            icon: const Icon(Icons.logout_rounded),
            label: const Text('Sign out'),
          ),
        ],
      ),
    );
  }
}
