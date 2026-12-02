// ignore: deprecated_member_use
import 'package:flutter/material.dart';

/// Assets and geometry ported from the supplied React BrandMarks/FeedScreen.
class ReferenceBrand extends StatelessWidget {
  const ReferenceBrand({super.key});
  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
    Image.asset('assets/reference/radar.png', width: 32, height: 32, excludeFromSemantics: true),
    const SizedBox(width: 8),
    Flexible(child: Text.rich(TextSpan(children: [
      const TextSpan(text: 'Radar '),
      TextSpan(text: 'Promo', style: TextStyle(color: Theme.of(context).colorScheme.primary)),
    ]), maxLines: 1, overflow: TextOverflow.ellipsis,
      style: const TextStyle(fontFamily: 'PlusJakartaSans', fontSize: 16, fontWeight: FontWeight.w800))),
  ]);
}

class ReferenceStoreBadge extends StatelessWidget {
  const ReferenceStoreBadge(this.store, {super.key, this.size = 32});
  final String store;
  final double size;
  static String keyFor(String value) {
    final name = value.toLowerCase();
    if (name.contains('amazon')) return 'amazon';
    if (name.contains('mercado')) return 'mercado-livre';
    if (name.contains('shopee')) return 'shopee';
    if (name.contains('aliexpress')) return 'aliexpress';
    if (name.contains('magalu') || name.contains('magazine')) return 'magalu';
    if (name.contains('kabum')) return 'kabum';
    return '';
  }
  @override
  Widget build(BuildContext context) {
    final key = keyFor(store);
    return ExcludeSemantics(child: ClipRRect(borderRadius: BorderRadius.circular(size / 4),
      child: key.isEmpty ? Container(width: size, height: size,
        color: Theme.of(context).colorScheme.primaryContainer,
        child: Icon(Icons.storefront_outlined, size: size * .6, color: Theme.of(context).colorScheme.onPrimaryContainer))
      : Image.asset('assets/reference/$key.png', width: size, height: size)));
  }
}

class ReferenceCoupon extends StatelessWidget {
  const ReferenceCoupon({super.key, required this.code, this.onCopy});
  final String code;
  final VoidCallback? onCopy;
  @override
  Widget build(BuildContext context) => Material(
    color: Theme.of(context).scaffoldBackgroundColor,
    borderRadius: BorderRadius.circular(12),
    child: CustomPaint(foregroundPainter: _CouponBorder(Theme.of(context).dividerColor),
      child: InkWell(borderRadius: BorderRadius.circular(12), onTap: onCopy,
        child: ConstrainedBox(constraints: const BoxConstraints(minHeight: 48),
          child: Padding(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Row(children: [
              Icon(Icons.confirmation_number_outlined, size: 16, color: Theme.of(context).colorScheme.primary),
              const SizedBox(width: 6),
              Expanded(child: Text(code, style: const TextStyle(fontFamily: 'DMMono',fontSize: 12,fontWeight: FontWeight.w600))),
              const SizedBox(width: 8),
              Icon(Icons.copy_outlined, size: 16, color: Theme.of(context).colorScheme.primary),
              const SizedBox(width: 4),
              Text('Copiar', style: TextStyle(fontSize: 12,fontWeight: FontWeight.w700,color: Theme.of(context).colorScheme.primary)),
            ]))))));
}
class _CouponBorder extends CustomPainter {
  const _CouponBorder(this.color);
  final Color color;
  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()..addRRect(RRect.fromRectAndRadius(Offset.zero & size, const Radius.circular(12)));
    final paint = Paint()..color=color..style=PaintingStyle.stroke..strokeWidth=1;
    for (final metric in path.computeMetrics()) {
      for (double offset=0; offset<metric.length; offset+=8) {
        canvas.drawPath(metric.extractPath(offset, (offset+4).clamp(0.0, metric.length).toDouble()), paint);
      }
    }
  }
  @override
  bool shouldRepaint(_CouponBorder oldDelegate) => color != oldDelegate.color;
}
