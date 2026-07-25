from machine import Pin, UART
import time
import struct

# --- PIN ve UART ---
# Pico TX (GP4) -> LoRa RXD | Pico RX (GP5) -> LoRa TXD
lora_uart = UART(1, baudrate=9600, tx=Pin(4), rx=Pin(5))

# UKB v1.1 paket boyutu
PKT1_ID = 0x01
PKT2_ID = 0x02
PKT1_LEN = 26   # v1.0=25; v1.1=+packet_seq
PKT2_LEN = 14
# struct: little-endian, UKB lora_telem ile ayni
FMT_P1 = "<BfffffBBHB"  # 26 byte
FMT_P2 = "<BiiHBBB"     # 14 byte

# E22/E220 RSSI enable ise True (E32'de False)
MODULE_RSSI_APPEND = False

buf = bytearray()
REC_NAME = {0: "yok", 2: "drogue", 3: "ana", 4: "ikisi"}

_last_seq = None
_rx_ok = 0
_rx_lost = 0


def rssi_to_dbm(rssi_byte):
    return -(256 - (rssi_byte & 0xFF))


def quality_label(pct):
    if pct >= 90:
        return "Iyi"
    if pct >= 70:
        return "Orta"
    if pct >= 40:
        return "Zayif"
    return "Kritik"


def note_seq(seq):
    """Seq kaybindan link kalitesi (%) uret."""
    global _last_seq, _rx_ok, _rx_lost
    if _last_seq is None:
        _last_seq = seq
        _rx_ok = 1
        return 100, 0
    expected = (_last_seq + 1) & 0xFF
    gap = (seq - expected) & 0xFF
    if gap:
        _rx_lost += gap
    _rx_ok += 1
    _last_seq = seq
    total = _rx_ok + _rx_lost
    pct = int(100 * _rx_ok / total) if total else 100
    return pct, gap


def try_extract():
    """buf icinden 0x01/0x02 paketlerini ayikla."""
    global buf
    while True:
        if len(buf) == 0:
            return

        if buf[0] not in (PKT1_ID, PKT2_ID):
            buf = buf[1:]
            continue

        payload_len = PKT1_LEN if buf[0] == PKT1_ID else PKT2_LEN
        need = payload_len + (1 if MODULE_RSSI_APPEND else 0)
        if len(buf) < need:
            return

        pkt = bytes(buf[:payload_len])
        rssi = buf[payload_len] if MODULE_RSSI_APPEND else None
        buf = buf[need:]

        if pkt[0] == PKT1_ID:
            _print_p1(pkt, rssi)
        else:
            _print_p2(pkt, rssi)


def _print_p1(data, rssi):
    try:
        pid, p, alt, pitch, roll, yaw, rangle, rec, bits, seq = struct.unpack(FMT_P1, data)
    except Exception:
        return
    pct, gap = note_seq(seq)
    rec_s = REC_NAME.get(rec, str(rec))
    line = (
        "P1 P={:.2f}hPa Alt={:.2f}m Pitch={:.2f} Roll={:.2f} Yaw={:.2f} "
        "RAngle={} Rec={}({}) Bits=0x{:04X} Seq={} "
        "Link={}% ({}) lost_gap={}".format(
            p, alt, pitch, roll, yaw, rangle, rec, rec_s, bits, seq,
            pct, quality_label(pct), gap
        )
    )
    if rssi is not None:
        line += " RSSI={} (~{} dBm)".format(rssi, rssi_to_dbm(rssi))
    print(line)


def _print_p2(data, rssi):
    try:
        pid, lat_i, lon_i, spd_i, sats, hdop_i, fix = struct.unpack(FMT_P2, data)
    except Exception:
        return
    lat = lat_i / 1000000.0
    lon = lon_i / 1000000.0
    spd = spd_i / 10.0
    hdop = hdop_i / 10.0
    line = (
        "P2 Lat={:.6f} Lon={:.6f} Spd={:.1f}km/h Sats={} HDOP={:.1f} Fix={}".format(
            lat, lon, spd, sats, hdop, fix
        )
    )
    if rssi is not None:
        line += " RSSI={} (~{} dBm)".format(rssi, rssi_to_dbm(rssi))
    print(line)


print("========================================")
print("Yer Istasyonu Alıcısı (binary LE v1.1)")
print("Pico GP4->LoRa RXD | GP5->LoRa TXD @9600")
print("Paket: 0x01=26B (+seq) | 0x02=14B GPS")
print("MODULE_RSSI_APPEND={}".format(MODULE_RSSI_APPEND))
print("========================================")

while True:
    n = lora_uart.any()
    if n:
        chunk = lora_uart.read(n)
        if chunk:
            buf.extend(chunk)
            if len(buf) > 512:
                buf = buf[-64:]
            try_extract()
    time.sleep(0.01)

