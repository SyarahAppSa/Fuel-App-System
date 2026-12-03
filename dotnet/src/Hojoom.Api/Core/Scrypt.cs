using System.Buffers.Binary;
using System.Numerics;
using System.Security.Cryptography;
using System.Text;

namespace Hojoom.Api.Core;

/// <summary>
/// تجزئة كلمات المرور متوافقة مع الخادم الحالي: scrypt$&lt;salt-hex&gt;$&lt;hash-hex&gt;
/// (crypto.scryptSync بالقيم الافتراضية N=16384, r=8, p=1، طول 32 بايت، والملح يُستخدم كنص).
/// </summary>
public static class Passwords
{
    const int N = 16384, R = 8, P = 1, Len = 32;

    public static string Hash(string pw)
    {
        var salt = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
        return $"scrypt${salt}${Convert.ToHexStringLower(Derive(Encoding.UTF8.GetBytes(pw), Encoding.UTF8.GetBytes(salt)))}";
    }
    public static bool Verify(string pw, string stored)
    {
        var parts = stored.Split('$');
        if (parts.Length != 3 || parts[0] != "scrypt") return false;
        var expected = Convert.FromHexString(parts[2]);
        var test = Derive(Encoding.UTF8.GetBytes(pw), Encoding.UTF8.GetBytes(parts[1]), expected.Length);
        return CryptographicOperations.FixedTimeEquals(test, expected);
    }

    public static byte[] Derive(byte[] pw, byte[] salt, int len = Len, int n = N, int r = R, int p = P)
    {
        var b = Rfc2898DeriveBytes.Pbkdf2(pw, salt, 1, HashAlgorithmName.SHA256, p * 128 * r);
        var x = new uint[32 * r]; var v = new uint[32 * r * n]; var tmp = new uint[16];
        for (var i = 0; i < p; i++)
        {
            var off = i * 128 * r;
            for (var k = 0; k < 32 * r; k++) x[k] = BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(off + k * 4));
            for (var j = 0; j < n; j++) { Array.Copy(x, 0, v, j * 32 * r, 32 * r); BlockMix(x, tmp, r); }
            for (var j = 0; j < n; j++)
            {
                var idx = (int)(x[(2 * r - 1) * 16] & (uint)(n - 1));
                for (var k = 0; k < 32 * r; k++) x[k] ^= v[idx * 32 * r + k];
                BlockMix(x, tmp, r);
            }
            for (var k = 0; k < 32 * r; k++) BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(off + k * 4), x[k]);
        }
        return Rfc2898DeriveBytes.Pbkdf2(pw, b, 1, HashAlgorithmName.SHA256, len);
    }
    static void BlockMix(uint[] b, uint[] x, int r)
    {
        var y = new uint[32 * r];
        Array.Copy(b, (2 * r - 1) * 16, x, 0, 16);
        for (var i = 0; i < 2 * r; i++)
        {
            for (var k = 0; k < 16; k++) x[k] ^= b[i * 16 + k];
            Salsa(x);
            Array.Copy(x, 0, y, (i % 2 == 0 ? i / 2 : r + i / 2) * 16, 16);
        }
        Array.Copy(y, b, 32 * r);
    }
    static void Salsa(uint[] b)
    {
        var x = (uint[])b.Clone();
        for (var i = 0; i < 8; i += 2)
        {
            x[4] ^= BitOperations.RotateLeft(x[0] + x[12], 7); x[8] ^= BitOperations.RotateLeft(x[4] + x[0], 9);
            x[12] ^= BitOperations.RotateLeft(x[8] + x[4], 13); x[0] ^= BitOperations.RotateLeft(x[12] + x[8], 18);
            x[9] ^= BitOperations.RotateLeft(x[5] + x[1], 7); x[13] ^= BitOperations.RotateLeft(x[9] + x[5], 9);
            x[1] ^= BitOperations.RotateLeft(x[13] + x[9], 13); x[5] ^= BitOperations.RotateLeft(x[1] + x[13], 18);
            x[14] ^= BitOperations.RotateLeft(x[10] + x[6], 7); x[2] ^= BitOperations.RotateLeft(x[14] + x[10], 9);
            x[6] ^= BitOperations.RotateLeft(x[2] + x[14], 13); x[10] ^= BitOperations.RotateLeft(x[6] + x[2], 18);
            x[3] ^= BitOperations.RotateLeft(x[15] + x[11], 7); x[7] ^= BitOperations.RotateLeft(x[3] + x[15], 9);
            x[11] ^= BitOperations.RotateLeft(x[7] + x[3], 13); x[15] ^= BitOperations.RotateLeft(x[11] + x[7], 18);
            x[1] ^= BitOperations.RotateLeft(x[0] + x[3], 7); x[2] ^= BitOperations.RotateLeft(x[1] + x[0], 9);
            x[3] ^= BitOperations.RotateLeft(x[2] + x[1], 13); x[0] ^= BitOperations.RotateLeft(x[3] + x[2], 18);
            x[6] ^= BitOperations.RotateLeft(x[5] + x[4], 7); x[7] ^= BitOperations.RotateLeft(x[6] + x[5], 9);
            x[4] ^= BitOperations.RotateLeft(x[7] + x[6], 13); x[5] ^= BitOperations.RotateLeft(x[4] + x[7], 18);
            x[11] ^= BitOperations.RotateLeft(x[10] + x[9], 7); x[8] ^= BitOperations.RotateLeft(x[11] + x[10], 9);
            x[9] ^= BitOperations.RotateLeft(x[8] + x[11], 13); x[10] ^= BitOperations.RotateLeft(x[9] + x[8], 18);
            x[12] ^= BitOperations.RotateLeft(x[15] + x[14], 7); x[13] ^= BitOperations.RotateLeft(x[12] + x[15], 9);
            x[14] ^= BitOperations.RotateLeft(x[13] + x[12], 13); x[15] ^= BitOperations.RotateLeft(x[14] + x[13], 18);
        }
        for (var i = 0; i < 16; i++) b[i] += x[i];
    }
}
