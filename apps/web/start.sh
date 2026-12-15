#!/bin/sh
set -eu
dns=$(awk '$1=="nameserver" {print $2;exit}' /etc/resolv.conf)
case "$dns" in *:*) dns="[$dns]";; esac
sed "s/@DNS@/$dns/" /etc/nginx/nginx.conf > /tmp/atlas.conf
exec nginx -e stderr -c /tmp/atlas.conf -g 'daemon off;'
